/**
 * The app's main process: one window, the song engine behind it, and the songs folder.
 */
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, powerSaveBlocker, protocol, shell } from "electron";
import path from "node:path";
import { APP_NAME, CHANNELS, FEEDBACK_LIMITS, FEEDBACK_URL, SAVE_FORMATS, WEBSITE_PAGES, anotherTakeOf, type BestTakeCounts, type CheckIn, type FailureCounts, type LineFixCounts, type PhoneCounts, type VideoCounts, type EngineStatus, type FeedbackDraft, type FeedbackResult, type FirstWeekNumbers, type SaveFormat, type SongProgress, type SongRequest, type WebsitePage } from "../src/shared/app-api.ts";
import { LONGEST_STYLE_CHARACTERS, RESTYLE_STRENGTHS, type RestyleStrength, type SongText } from "../src/shared/engine-protocol.ts";
import { RELEASE_NOTES, whatsNewOnOpen } from "../src/shared/release-notes.ts";
import { writeFile } from "node:fs/promises";
import { fileNameFor, Library } from "./library.ts";
import { setMenu } from "./menu.ts";
import { logError, startAppLog } from "./app-log.ts";
import { resolvePaths } from "./paths.ts";
import { handlePhone } from "./phone-sharing.ts";
import { offerApplicationsFolder } from "./applications-folder.ts";
import { graphicsDevices, graphicsLine } from "./graphics.ts";
import { appCopy, bestTakeLine, detailsWithLogs, failuresLine, feedbackDetails, lineFixLine, numbersMessage, phoneLine, videosLine, sendFeedback, songTimeLine, type FeedbackSystem } from "./feedback.ts";
import { fixableLine } from "../src/shared/sung-elsewhere.ts";
import { checkInDue, firstWeekLine, startedWeek, withTake } from "./first-week.ts";
import { readSettings, writeSettings, type Settings } from "./settings.ts";
import { NO_SETUP_TIME, setupTimeLine, startedApp, withStatus } from "./setup-time.ts";
import { SongEngine } from "./song-engine.ts";
import { songResponse } from "./song-response.ts";
import { installUpdate, startUpdates, updateSource } from "./updates.ts";
import { licensesShown, openChromiumNotices, openSource } from "./licenses.ts";

const paths = resolvePaths();
// The main process's errors, which a packaged copy shows nowhere else (a feedback report may carry the end).
startAppLog(paths.logs);

// Electron asks for custom schemes before the app is ready; song:// plays files from the songs folder.
// corsEnabled: the window is a file:// page, so its fetch of a song (to save an MP3 or WAV) is
// cross-origin, which Chromium refuses for a scheme without it (review, 2026-11-02).
protocol.registerSchemesAsPrivileged([
  { scheme: "song", privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } },
]);

// Set by the checks, never by a person's copy (scripts/start.ts): the app runs behind whatever the developer is
// doing, with no focus, Dock icon, app switch or sound, so a check never takes their screen.
const BEHIND = process.env.MUSIC_BEHIND === "1";

// One engine per computer: a second launch only brings the first window forward.
if (!app.requestSingleInstanceLock()) app.quit();
else void start();

async function start(): Promise<void> {
  await app.whenReady();
  if (BEHIND && process.platform === "darwin") {
    app.setActivationPolicy("accessory"); // no Dock icon, never the app in front
    app.dock?.hide();
  }
  const settings = await readSettings(paths.settings);
  // Each change saved onto what's saved already, so saving one setting never drops another, and each write after
  // the last, so two never overlap.
  let saved: Promise<void> = Promise.resolve();
  const saveSettings = (change: Partial<Settings>): Promise<void> => {
    Object.assign(settings, change);
    saved = saved.catch(() => undefined).then(() => writeSettings(paths.settings, settings));
    return saved;
  };
  const trash = (file: string) => shell.trashItem(file);
  // The store's copy reaches a folder the person picked only while they pick it, then through its bookmark. One
  // gone stale (the folder renamed, moved, or on a drive not plugged in) throws: the songs go back to Music ›
  // Songbrew rather than the app opening no window (review, 2026-11-13).
  if (process.mas && settings.songsFolderBookmark) {
    try {
      app.startAccessingSecurityScopedResource(settings.songsFolderBookmark);
    } catch (error) {
      logError("songs_folder_bookmark_stale", settings.songsFolder ?? "", error);
      delete settings.songsFolder;
      delete settings.songsFolderBookmark;
      await saveSettings({}); // written whole, without them
    }
  }
  // A songs folder picked at the very place an earlier name's default was (Music › Songbrew) moved with it at this
  // start (paths.ts): the setting would name a folder gone, so the default, where its songs now are, takes over.
  if (paths.songsFolderMovedFrom && settings.songsFolder && path.resolve(settings.songsFolder) === path.resolve(paths.songsFolderMovedFrom)) {
    delete settings.songsFolder;
    delete settings.songsFolderBookmark;
    await saveSettings({});
  }
  let library = new Library(settings.songsFolder ?? paths.defaultSongs, trash);
  let window: BrowserWindow | null = null;
  // The Mac's app menu checks in the window, where Settings › About shows what the check found.
  setMenu(updateSource() === "mac_app_store" ? null : () => {
    window?.show();
    window?.webContents.send(CHANNELS.checkForUpdatesAsked);
  }, () => {
    window?.show();
    window?.webContents.send(CHANNELS.licensesAsked);
  });
  // Keeps the computer awake through setup's download or a song, as the speed test's caffeinate did.
  let awake: number | null = null;
  const keepAwakeWhileBusy = () => {
    if (engine.busy() && awake === null) awake = powerSaveBlocker.start("prevent-app-suspension");
    if (!engine.busy() && awake !== null) {
      powerSaveBlocker.stop(awake);
      awake = null;
    }
  };
  // The first week's count (first-week.ts): from the first time the engine is ready, on a library with no songs
  // yet; a copy set up before 0.1.30 has songs then, and is never counted (null).
  const startFirstWeek = async () => {
    if (settings.firstWeek !== undefined) return;
    const songs = await library.list();
    await saveSettings({ firstWeek: songs.length ? null : startedWeek(new Date()) });
  };
  // Setup's running time (setup-time.ts): kept in memory at each status, written when a run starts or ends and
  // otherwise every 10 s of setup, as its progress comes every second or so: a quit loses no more than that.
  if (settings.setupTime) settings.setupTime = startedApp(settings.setupTime);
  let setupSecondsWritten = settings.setupTime?.seconds ?? 0;
  const timeSetup = async (status: EngineStatus) => {
    const before = settings.setupTime ?? NO_SETUP_TIME;
    const after = withStatus(before, status, new Date());
    if (after === before) return;
    settings.setupTime = after;
    if (after.runs !== before.runs || after.lastSeen === null || after.seconds - setupSecondsWritten >= 10) {
      setupSecondsWritten = after.seconds;
      await saveSettings({ setupTime: after });
    }
  };
  // The best take first's extra takes (src/best-take-view.ts): made without a press, so the first week counts one
  // only once the person claims it with Make another take; each is counted for the feature's retro.
  const extras = new Set<string>();
  const extrasDone = new Map<string, string>(); // an extra finished before its claim: its song's key
  const countBestTake = (change: Partial<BestTakeCounts>) => {
    const counts = { extras: 0, offers: 0, played: 0, linesGained: 0, smallGains: 0, ...settings.bestTake };
    return saveSettings({ bestTake: { extras: counts.extras + (change.extras ?? 0), offers: counts.offers + (change.offers ?? 0),
      played: counts.played + (change.played ?? 0), linesGained: counts.linesGained + (change.linesGained ?? 0),
      smallGains: counts.smallGains + (change.smallGains ?? 0) } });
  };
  // Fix this line (src/line-fix-view.ts): its counts for the retro, a fix counted where it's made.
  const countLineFix = (change: Partial<LineFixCounts>) => {
    const counts = { offered: 0, asked: 0, fixed: 0, ...settings.lineFix };
    return saveSettings({ lineFix: { offered: counts.offered + (change.offered ?? 0), asked: counts.asked + (change.asked ?? 0),
      fixed: counts.fixed + (change.fixed ?? 0) } });
  };
  const countFirstWeek = async (progress: SongProgress) => {
    if (progress.state === "done" && extras.has(progress.songId)) {
      extras.delete(progress.songId);
      extrasDone.set(progress.songId, progress.song.songKey);
      await countBestTake({ extras: 1 });
      return;
    }
    if (progress.state !== "done" || !settings.firstWeek) return;
    const counted = withTake(settings.firstWeek, new Date(), { songKey: progress.song.songKey });
    if (counted !== settings.firstWeek) await saveSettings({ firstWeek: counted }); // the same week once it's over
  };
  // Failures the person met, for the failure reports' retro (app-api.ts › FailureCounts); a background take's (the best
  // take first's, Fix this line's tries) aren't theirs, and say nothing to them.
  const countFailures = (change: Partial<FailureCounts>) => {
    const counts = { failures: 0, opened: 0, sent: 0, ...settings.failures };
    return saveSettings({ failures: { failures: counts.failures + (change.failures ?? 0), opened: counts.opened + (change.opened ?? 0),
      sent: counts.sent + (change.sent ?? 0) } });
  };
  const lineFixTries = new Set<string>();
  const engine: SongEngine = new SongEngine(paths, library, {
    status: (status) => {
      window?.webContents.send(CHANNELS.statusChanged, status);
      if (status.state === "failed") countFailures({ failures: 1 }).catch((error: unknown) => logError("failures_unsaved", error));
      keepAwakeWhileBusy();
      if (status.state === "ready") startFirstWeek().catch((error: unknown) => logError("first_week_unsaved", error));
      if (status.state === "ready" && computerName(status) !== settings.computer) {
        saveSettings({ computer: computerName(status) }).catch((error: unknown) => logError("computer_unsaved", error));
      }
      timeSetup(status).catch((error: unknown) => logError("setup_time_unsaved", error));
    },
    progress: (progress) => {
      window?.webContents.send(CHANNELS.songProgress, progress);
      keepAwakeWhileBusy();
      const background = extras.has(progress.songId) || lineFixTries.has(progress.songId);
      if (progress.state === "failed" && !background) countFailures({ failures: 1 }).catch((error: unknown) => logError("failures_unsaved", error));
      if (["failed", "cancelled", "line-fixed", "line-not-fixed"].includes(progress.state)) lineFixTries.delete(progress.songId);
      // A fix counted where it's known: in the engine's answer.
      if (progress.state === "line-fixed") countLineFix({ fixed: 1 }).catch((error: unknown) => logError("line_fix_unsaved", error));
      countFirstWeek(progress).catch((error: unknown) => logError("first_week_unsaved", error));
    },
  }, app.getLocale().split("-")[0] ?? "en");
  // A copy never used has nothing to catch up on: its version counts as opened, also when it updated before its first
  // setup (review, 2026-11-13). Used means set up here, or its studio shown since 0.1.30, which left the first week's
  // record, so parts removed in Settings don't make it new again. A copy used before, by a version that kept no
  // record of what it opened (before 0.1.32), is told this version's news (whatsNew below).
  const used = settings.firstWeek !== undefined || (await engine.wasSetUp());
  // A copy set up before its setup was timed (0.1.34) isn't timed later either: a setup it runs again by itself (a
  // new ACE-Step pin) would read as its first, a minute long (review, 2026-11-14).
  if (used && settings.setupTime === undefined) await saveSettings({ setupTime: { ...NO_SETUP_TIME, finished: true } });
  if (settings.openedVersion !== app.getVersion() && !used) await saveSettings({ openedVersion: app.getVersion() });

  protocol.handle("song", async (request) => {
    try {
      const songId = decodeURIComponent(new URL(request.url).pathname.slice(1));
      return await songResponse(library.songFile(songId), request.headers.get("range"));
    } catch {
      return new Response(null, { status: 404 });
    }
  });

  ipcMain.handle(CHANNELS.status, () => engine.currentStatus());
  ipcMain.handle(CHANNELS.setUp, () => engine.setUp());
  ipcMain.handle(CHANNELS.makeSong, (_event, request: unknown) => {
    if (!isSongRequest(request)) throw new Error("not a song request");
    return engine.makeSong(request);
  });
  ipcMain.handle(CHANNELS.cancel, (_event, songId: string) => engine.cancel(songId));
  ipcMain.handle(CHANNELS.makeExtraTake, async (_event, songId: unknown) => {
    const take = (await library.list()).find((song) => song.id === songId);
    if (!take || take.instrumental) throw new Error(`no take with words to make again: ${String(songId)}`);
    const extra = await engine.makeSong(anotherTakeOf(take), { background: true });
    extras.add(extra);
    return extra;
  });
  ipcMain.handle(CHANNELS.claimTake, async (_event, songId: unknown) => {
    if (typeof songId !== "string") return;
    // Still being made: an extra take all the same, and counted in the first week when done, as the person's.
    if (extras.delete(songId)) await countBestTake({ extras: 1 });
    const songKey = extrasDone.get(songId);
    if (songKey === undefined || !settings.firstWeek) return;
    extrasDone.delete(songId);
    const counted = withTake(settings.firstWeek, new Date(), { songKey });
    if (counted !== settings.firstWeek) await saveSettings({ firstWeek: counted });
  });
  ipcMain.handle(CHANNELS.fixLine, async (_event, songId: unknown, index: unknown) => {
    const take = (await library.list()).find((song) => song.id === songId);
    const verdict = typeof index === "number" ? take?.heard?.[index] : undefined;
    // Only a line the hearing marked never sung, which the take's own singing can put back (the window offers no other).
    if (!take?.heard || take.instrumental || !verdict || verdict.sung !== 0 || !fixableLine(take.heard, take.lines ?? [], index as number)) {
      throw new Error(`no skipped line to fix from the take's own singing: ${String(songId)} ${String(index)}`);
    }
    // The person's press comes first: the best take first's background take is called off, so the fix doesn't wait on it.
    await engine.callOff([...extras]);
    const fixing = await engine.fixLine(take, { index: index as number, text: verdict.text });
    lineFixTries.add(fixing);
    return fixing;
  });
  ipcMain.handle(CHANNELS.noteLyricVideo, (_event, made: unknown) => {
    const { size, tag } = (made ?? {}) as { size?: unknown; tag?: unknown };
    const counts: VideoCounts = { made: 0, larger: 0, tagOff: 0, ...settings.videos };
    return saveSettings({ videos: { made: counts.made + 1, larger: counts.larger + (size === "larger" ? 1 : 0), tagOff: counts.tagOff + (tag === false ? 1 : 0) } });
  });
  // Send to your phone (phone-sharing.ts): stopped with the window and when the songs folder changes; counted for its retro.
  const phone = handlePhone({ window: () => window, library: () => library, count: (change) => {
    const counts: PhoneCounts = { sessions: 0, connected: 0, played: 0, saved: 0, noPhone: 0, ...settings.phone };
    return saveSettings({ phone: { sessions: counts.sessions + (change.sessions ?? 0), connected: counts.connected + (change.connected ?? 0),
      played: counts.played + (change.played ?? 0), saved: counts.saved + (change.saved ?? 0), noPhone: counts.noPhone + (change.noPhone ?? 0) } });
  } });
  ipcMain.handle(CHANNELS.noteFailureReport, (_event, event: unknown) => {
    if (event === "opened") return countFailures({ opened: 1 });
    if (event === "sent") return countFailures({ sent: 1 });
  });
  ipcMain.handle(CHANNELS.noteLineFix, (_event, event: unknown) => {
    if (event === "offered") return countLineFix({ offered: 1 });
    if (event === "asked") return countLineFix({ asked: 1 });
  });
  ipcMain.handle(CHANNELS.noteBestTake, (_event, event: unknown, moreLines: unknown) => {
    const lines = typeof moreLines === "number" && moreLines > 0 ? Math.round(moreLines) : 0;
    if (event === "offered") return countBestTake({ offers: 1 });
    if (event === "small") return countBestTake({ smallGains: 1 });
    if (event === "played") return countBestTake({ played: 1, linesGained: lines });
  });
  ipcMain.handle(CHANNELS.songs, () => library.list());
  ipcMain.handle(CHANNELS.rename, (_event, songId: string, title: string) => library.rename(songId, String(title)));
  ipcMain.handle(CHANNELS.moveToTrash, (_event, songId: string) => library.moveToTrash(songId));
  ipcMain.handle(CHANNELS.keepTake, (_event, songId: string) => library.keepTake(songId));
  ipcMain.handle(CHANNELS.redoPart, async (_event, songId: string, start: unknown, end: unknown, mode: unknown, part: unknown) => {
    if (typeof start !== "number" || typeof end !== "number" || !(start >= 0 && start < end)) throw new Error("not a part of a song");
    if (mode !== "keep_beat" && mode !== "new_idea") throw new Error(`not a way to redo a part: ${String(mode)}`);
    if (typeof part !== "string" || !part) throw new Error("a redone part needs its name");
    const take = (await library.list()).find((song) => song.id === songId);
    if (!take) throw new Error(`no such song: ${songId}`);
    if (take.instrumental || !take.lines) throw new Error("only a song whose lyrics were timed has parts to redo");
    return engine.redoPart(take, start, end, mode, part);
  });
  ipcMain.handle(CHANNELS.restyle, async (_event, songId: string, style: unknown, strength: unknown) => {
    if (typeof style !== "string" || !style.trim() || style.length > LONGEST_STYLE_CHARACTERS) throw new Error("a restyle needs its new style");
    if (!RESTYLE_STRENGTHS.includes(strength as RestyleStrength)) throw new Error(`not a restyle strength: ${String(strength)}`);
    const take = (await library.list()).find((song) => song.id === songId);
    if (!take) throw new Error(`no such song: ${songId}`);
    return engine.restyle(take, style.trim(), strength as RestyleStrength);
  });
  ipcMain.handle(CHANNELS.showInFolder, (_event, songId: string) => shell.showItemInFolder(library.songFile(songId)));
  ipcMain.handle(CHANNELS.saveCopy, async (_event, songId: string, format: unknown, file: Uint8Array) => {
    if (typeof format !== "string" || !Object.hasOwn(SAVE_FORMATS, format)) throw new Error(`not a format the app saves: ${String(format)}`);
    const song = await library.song(songId);
    const choice = await dialog.showSaveDialog({
      defaultPath: path.join(app.getPath("downloads"), `${fileNameFor(song.title)}.${format}`),
      filters: [{ name: SAVE_FORMATS[format as SaveFormat], extensions: [format] }],
    });
    if (choice.canceled || !choice.filePath) return null;
    await writeFile(choice.filePath, file);
    return choice.filePath;
  });
  ipcMain.handle(CHANNELS.songsFolder, () => library.folder);
  // The store's copy starts its engine again for a new folder (SongEngine.restartToReach), which can't happen
  // while a song is made or the models load: the window then says to wait (src/settings-view.ts).
  ipcMain.handle(CHANNELS.chooseSongsFolder, async () => {
    if (process.mas) await engine.callOff([...extras]); // not the person's: called off, so it doesn't refuse the change
    if (process.mas && engine.busy()) throw new Error("songs_folder_busy");
    const choice = await dialog.showOpenDialog({ defaultPath: library.folder, properties: ["openDirectory", "createDirectory"], securityScopedBookmarks: process.mas === true });
    const folder = choice.filePaths[0];
    if (choice.canceled || !folder) return null;
    const bookmark = choice.bookmarks?.[0];
    if (process.mas && !bookmark) logError("songs_folder_no_bookmark", folder); // reachable until the app quits
    if (process.mas && !(await engine.restartToReach())) throw new Error("songs_folder_busy");
    await saveSettings({ songsFolder: folder, ...(process.mas && bookmark ? { songsFolderBookmark: bookmark } : {}) });
    library = new Library(folder, trash);
    engine.useLibrary(library);
    phone.stop(); // its songs were the old folder's
    return folder;
  });
  ipcMain.handle(CHANNELS.removeDownloads, () => engine.removeDownloads());
  ipcMain.handle(CHANNELS.downloadsBytes, () => engine.downloadsBytes());
  ipcMain.handle(CHANNELS.appVersion, () => app.getVersion());
  const updates = startUpdates((news) => window?.webContents.send(CHANNELS.updateChanged, news));
  // Kept by updates.ts, so a window that opens after the news still hears of it.
  ipcMain.handle(CHANNELS.update, () => updates.found());
  ipcMain.handle(CHANNELS.updateSource, () => updateSource());
  ipcMain.handle(CHANNELS.checkForUpdates, () => updates.check());
  // Quitting would cut short setup or a song (killAll), and the window hides Restart to update then; a song's
  // lyric timing, about 20 s on a Mac, is waited out (SongEngine.idleSoon). Once only, whichever of its buttons asks:
  // a second quitAndInstall would clear electron-updater's mark and run the installer again at quit (review, 2026-11-13).
  let installing: Promise<boolean> | null = null;
  ipcMain.handle(CHANNELS.installUpdate, () => {
    // A take the best take first was making isn't the person's: called off rather than waited for.
    installing ??= engine.callOff([...extras]).then(() => engine.idleSoon()).then((idle) => {
      const found = updates.found();
      // In front when the person pressed it in the window; behind when the app runs behind (BEHIND) or wasn't focused.
      if (idle && found) installUpdate(found.version, !BEHIND && BrowserWindow.getFocusedWindow() !== null);
      else installing = null;
      return idle;
    });
    return installing;
  });
  // Asked by the studio as it first shows: what changed since the version this copy last opened, the one time
  // (src/whats-new-view.ts). Marked as it answers, as the check-in is: a window that never shows it (closed at
  // once) loses this version's news rather than repeating it at every open.
  ipcMain.handle(CHANNELS.whatsNew, async () => {
    const { notes, record } = whatsNewOnOpen(RELEASE_NOTES, settings.openedVersion, app.getVersion());
    if (record) await saveSettings({ openedVersion: record });
    return notes;
  });
  // The open-source licenses, offline (licenses.ts): the Python packages' own files where setup installed them.
  ipcMain.handle(CHANNELS.licenses, async () => licensesShown(paths, await engine.installedPython()));
  ipcMain.handle(CHANNELS.openLicenseSource, (_event, url: unknown) => openSource(String(url)));
  ipcMain.handle(CHANNELS.openChromiumNotices, () => openChromiumNotices());
  // For the rename's note (src/main.ts): its line on the songs folder only where the folder in use is the one that moved.
  ipcMain.handle(CHANNELS.songsFolderMoved, () => paths.songsFolderMovedFrom !== null && library.folder === paths.defaultSongs);
  // Feedback goes to Hub Nexus (feedback.ts); a copy run from the repo only ever asks for a dry run,
  // so trying it, or a check, never writes a real report.
  const feedbackUrl = app.isPackaged ? FEEDBACK_URL : `${FEEDBACK_URL}?dryRun=1`;
  const system: FeedbackSystem = { version: app.getVersion(), platform: process.platform, systemVersion: process.getSystemVersion(), arch: process.arch };
  ipcMain.handle(CHANNELS.feedbackDetails, async () => {
    const status = engine.currentStatus();
    const songs = await library.list().catch(() => []);
    const last = songs[0];
    const details = feedbackDetails({
      system,
      copy: appCopy(process),
      computer: status.state === "ready" ? computerName(status) : null,
      graphics: await app.getGPUInfo("basic").then((info) => graphicsLine(graphicsDevices(info)), (error: unknown) => {
        logError("graphics_unreadable", error);
        return "not readable";
      }),
      status: status.state === "setting_up" ? `setting up (${status.step})` : status.state === "failed" ? `stopped (${status.error})` : status.state === "ready" ? "ready" : "not set up",
      setup: setupTimeLine(settings.setupTime),
      warnings: status.state === "ready" ? status.warnings : [],
      lastSong: last ? { lengthSeconds: last.lengthSeconds, secondsToMake: last.secondsToMake } : null,
      firstWeek: settings.firstWeek ? firstWeekLine(settings.firstWeek, new Date()) : null,
    });
    return detailsWithLogs(details, paths.logs, songs, [...new Set([settings.songsFolder ?? paths.defaultSongs, paths.defaultSongs])]);
  });
  // Asked by the studio as it opens: the count once seven days have passed, the one time (it's then marked asked).
  ipcMain.handle(CHANNELS.checkIn, async (): Promise<CheckIn | null> => {
    const week = settings.firstWeek;
    if (!week || !checkInDue(week, new Date())) return null;
    await saveSettings({ firstWeek: { ...week, askedAt: new Date().toISOString() } });
    return { songs: week.songKeys.length, takes: week.takes };
  });
  // Send just my numbers: the window shows this whole message, and the send sends exactly it, kept here between the
  // two, so the counts can't change in between; once sent, it's marked, so it isn't counted twice (review, 2026-11-14).
  let shownNumbers: { message: string; theme: "light" | "dark" } | null = null;
  ipcMain.handle(CHANNELS.firstWeekNumbers, async (_event, theme: unknown): Promise<FirstWeekNumbers | null> => {
    const week = settings.firstWeek;
    if (!week || (theme !== "light" && theme !== "dark")) return null; // not counted: no week yet, or set up before 0.1.30
    const status = engine.currentStatus();
    const songs = await library.list().catch(() => []);
    const message = numbersMessage({ system, copy: appCopy(process), setup: setupTimeLine(settings.setupTime), firstWeek: firstWeekLine(week, new Date()),
      songTime: songTimeLine(songs), bestTake: bestTakeLine(settings.bestTake), lineFix: lineFixLine(settings.lineFix), failures: failuresLine(settings.failures), videos: videosLine(settings.videos), phone: phoneLine(settings.phone),
      computer: status.state === "ready" ? computerName(status) : settings.computer ?? null, locale: app.getLocale(), theme });
    shownNumbers = { message, theme };
    return { message, sentAt: settings.numbersSentAt ?? null };
  });
  ipcMain.handle(CHANNELS.sendFirstWeekNumbers, async (): Promise<FeedbackResult> => {
    if (!shownNumbers || settings.numbersSentAt) return "refused"; // only what was shown, and once
    const result = await sendFeedback({ topic: "feedback", kind: null, message: shownNumbers.message, email: "", details: null,
      theme: shownNumbers.theme, locale: app.getLocale() }, system, feedbackUrl);
    if (result === "sent") await saveSettings({ numbersSentAt: new Date().toISOString() });
    return result;
  });
  ipcMain.handle(CHANNELS.sendFeedback, (_event, draft: unknown) => {
    if (!isFeedbackDraft(draft)) throw new Error("not feedback");
    return sendFeedback({ ...draft, locale: app.getLocale() }, system, feedbackUrl);
  });
  ipcMain.handle(CHANNELS.openWebsite, (_event, page: WebsitePage) => {
    if (!Object.hasOwn(WEBSITE_PAGES, page)) throw new Error(`not one of the app's pages: ${page}`);
    return shell.openExternal(WEBSITE_PAGES[page]);
  });

  window = new BrowserWindow({
    width: 1080,
    height: 760,
    minWidth: 400,
    minHeight: 560,
    title: APP_NAME,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#17171b" : "#ffffff",
    webPreferences: {
      preload: path.join(app.getAppPath(), "dist", "electron", "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  window.once("ready-to-show", () => {
    if (!BEHIND) {
      window?.show();
      return;
    }
    // Shown so it paints for the checks' pictures, but unseen, click-through and silent, never given focus.
    window?.setOpacity(0);
    window?.setIgnoreMouseEvents(true);
    window?.webContents.setAudioMuted(true);
    window?.showInactive();
  });
  // Sending to a closed window throws, and the engine's last events can arrive after it closes.
  // Its page gone (a crash), nothing would make what a phone asks for: sharing stops with it, as with the window.
  window.webContents.on("render-process-gone", () => phone.stop());
  window.on("closed", () => {
    window = null;
    phone.stop();
  });
  // The window is the app, never a browser: it opens no other page, and links go to the browser
  // through openWebsite.
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  await window.loadFile(path.join(app.getAppPath(), "dist", "renderer", "index.html"));
  // Asked before the engine starts: moving quits and reopens the app, which would cut short a setup or a
  // model load begun behind the question (seen on a laptop, 2026-11-11).
  const moving = await offerApplicationsFolder(window, settings.applicationsFolderDeclined ?? false, () => saveSettings({ applicationsFolderDeclined: true }));
  if (!moving) await engine.start();

  app.on("second-instance", () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  // Quits with its window on every system, the Mac too: the engine holds gigabytes of memory.
  app.on("window-all-closed", () => app.quit());
  // However the app quits (Cmd+Q skips window-all-closed), the engine and the installer go with it,
  // and what they started: a song mid-way would hold the graphics card, a download carry on unseen.
  app.on("will-quit", () => engine.killAll());
}

/** "Apple M3 Pro, 36 GB": the computer as the engine names it once ready. */
function computerName(status: Extract<EngineStatus, { state: "ready" }>): string {
  return `${status.computer.name}, ${status.computer.memory_gb} GB`;
}

function isSongRequest(value: unknown): value is SongRequest {
  const request = value as Partial<SongRequest> | null;
  return typeof request === "object" && request !== null
    && typeof request.idea === "string"
    && (request.lyrics === null || typeof request.lyrics === "string")
    && typeof request.instrumental === "boolean"
    && (request.lengthSeconds === null || typeof request.lengthSeconds === "number")
    && (request.seed === null || Number.isInteger(request.seed))
    && (request.songKey === null || typeof request.songKey === "string")
    && (request.text === null || isSongText(request.text))
    && (request.nameLine === null || typeof request.nameLine === "string");
}

function isFeedbackDraft(value: unknown): value is FeedbackDraft {
  const draft = value as Partial<FeedbackDraft> | null;
  return typeof draft === "object" && draft !== null
    && (draft.topic === "feedback" || draft.topic === "song_report")
    && (draft.kind === null || draft.kind === "problem" || draft.kind === "idea")
    && typeof draft.message === "string" && draft.message.length <= FEEDBACK_LIMITS.longestMessage
    && typeof draft.email === "string" && draft.email.length <= FEEDBACK_LIMITS.longestEmail
    && (draft.details === null || (typeof draft.details === "string" && draft.details.length <= FEEDBACK_LIMITS.longestDetails))
    && (draft.theme === "light" || draft.theme === "dark");
}

function isSongText(value: unknown): value is SongText {
  const text = value as Partial<SongText> | null;
  return typeof text === "object" && text !== null
    && [text.caption, text.lyrics, text.key, text.time_signature, text.language].every((field) => typeof field === "string")
    && (text.bpm === null || Number.isInteger(text.bpm))
    && (text.length_seconds === null || typeof text.length_seconds === "number");
}
