/**
 * The store screenshots: the five scenes, with real songs made on a rented
 * card (engine/check_on_modal.py --store-songs, into music/local/store-screens/songs), filed through the
 * library as the app files them, and shown in the window on the stand-in engine, light and dark, into
 * music/local/store-screens/<mac|windows>/ (cleared first). Each store's pictures are taken on its own
 * system, where the words (Show in Finder or Show in folder, 10 or 14 GB) and the type are that system's:
 * Apple's on this Mac, Microsoft's on GitHub's free Windows machine (.github/workflows/windows-store.yml),
 * which gets the songs from the draft release store-songs, as no machine of ours with a card runs Windows
 * (decided 2026-11-12: no paid machines for tests).
 *
 *   pnpm build && pnpm exec node --experimental-transform-types scripts/store-screens.ts
 *
 * Each scene shows its own thing, as Apple's pictures have no captions (a review of the first set,
 * 2026-11-11): setup under way (no "free" in view, Apple 2.3.7), a song being made from a description,
 * a song playing with its line lit, the takes of a song with a chorus redone, and the list of songs.
 */
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { _electron as electron, type CDPSession, type ElectronApplication, type Locator, type Page } from "playwright-core";
import { Library, titleFor } from "../electron/library.ts";
import { linesTimedByHearing, redoneLineTimes } from "../electron/line-times.ts";
import { heardSkipped, shortPartName, vocablesOnly } from "../src/lyric-lines.ts";
import { CHANNELS, SETUP_STEPS, type EngineStatus, type LyricLine, type SetupStep, type Song, type SongRequest, type TakeSource } from "../src/shared/app-api.ts";
import type { HeardLine, SongSeconds, SongText } from "../src/shared/engine-protocol.ts";
import { appFolder, electronEnvironment, electronProgram, watchFrontmost } from "./start.ts";
// Behind whatever the person at this computer is doing: fails loudly if the app in front changed (start.ts › watchFrontmost).
const stillBehind = watchFrontmost();

interface StorePictures {
  folder: "mac" | "windows";
  /** The window, in the page's own pixels, and how many of the picture's pixels each takes. */
  width: number;
  height: number;
  scale: number;
  /** How long a song takes to make, per second of song, on a computer the store's people have: the songs
   * were made on a card in 4–18 s, and a picture saying a faster computer's time would promise it to everyone
   * (Apple's guideline 2.3). */
  secondsPerSongSecond: number;
  /** Scene 5's setup steps, the store copy's own (app-api.ts › SETUP_STEPS): the Mac App Store's copy carries its
   * engine and only downloads the models, as Apple bars code downloads (guidelines
   * 2.4.5(iv) and 2.5.2); the Microsoft Store's installs its parts as the website's does. */
  setupSteps: readonly SetupStep[];
}

const STORES: Partial<Record<NodeJS.Platform, StorePictures>> = {
  // 2880×1800, Apple's 16:10 size. A Mac takes about 75 s for a 3-minute song, lyrics included (an M3 Pro,
  // measured in November 2026 and quoted on the guide's first page).
  darwin: { folder: "mac", width: 1440, height: 900, scale: 2, secondsPerSongSecond: 75 / 180, setupSteps: SETUP_STEPS.carried },
  // 1920×1080, Microsoft's size, from a window as tall as Apple's, so each scene shows what the Mac's does (at
  // 1536×864, setup's last example song was cut off). The installed app made a 2:17 song in 19 s on the rented
  // NVIDIA card (docs/features/making-songs.md, 2026-11-03), inside the listing's 15–30 s.
  win32: { folder: "windows", width: 1600, height: 900, scale: 1.2, secondsPerSongSecond: 19 / 137, setupSteps: SETUP_STEPS.installs },
};
const store = STORES[process.platform];
if (!store) throw new Error(`STORE_SCREENS_NO_STORE: no store's pictures are taken on ${process.platform}: Apple's on a Mac, Microsoft's on Windows`);

const local = path.resolve(appFolder, "..", "local");
const made = path.join(local, "store-screens", "songs");
const out = path.join(local, "store-screens", store.folder);
// Setup part-way through the models: they and the recognizer's weights are about 9.3 GB on every system
// (app-api.ts › DOWNLOAD_GIGABYTES: the rest of the Mac's 10 and Windows' 14 is Python's packages).
const SETUP_UNDER_WAY: EngineStatus = { state: "setting_up", step: "models", steps: store.setupSteps, fraction: 0.44, bytes: 4.1e9, totalBytes: 9.3e9 };
// uv fetches Python and the stand-in's two packages at the first start on a fresh machine.
const STUDIO_SECONDS = 180;

interface Made {
  request_id: string;
  event: string;
  [field: string]: unknown;
}

/** Which songs the scenes show, by title: the song with its takes and a song played with its lines lit (the
 * others are picked in the window, where their parts show: otherTimedSong), and each song's lines the window says
 * weren't sung, so a scene shows the one that sang the most ("11 lines weren't sung" read as the app failing, in
 * the first pictures with the recognizer at work, 2026-11-12). */
interface Scenes {
  takesTitle: string;
  playedTitle: string;
  linesNotSung: Map<string, number>;
}

interface Run {
  folder: string;
  events: Made[];
  ideas: string[]; // engine/store_songs.py's, in its order
  texts: Map<string, SongText>;
}

async function readRun(folder: string): Promise<Run> {
  const events = (await readFile(path.join(folder, "events.jsonl"), "utf8")).trim().split("\n").map((line) => JSON.parse(line) as Made);
  const ideas = JSON.parse(await readFile(path.join(folder, "ideas.json"), "utf8").catch(() => readFile(path.join(made, "ideas.json"), "utf8"))) as string[];
  const texts = new Map<string, SongText>();
  for (const event of events.filter((candidate) => candidate.event === "song_text")) {
    const { event: _, request_id, ...text } = event;
    texts.set(request_id, text as unknown as SongText);
  }
  return { folder, events, ideas, texts };
}

/** The card's songs, filed in the songs folder as the app would: each a take of its song with its lines and the
 * recognizer's hearing (song-engine.ts › fileHeard), the second take and the redone chorus under the song they
 * came from, filed last so that song leads the list. Earlier runs kept beside it (songs-<date>) add their songs
 * whose lines were timed, but none the list already has: a run made with the same seeds can write the same song.
 * A song whose title is only an ad-lib ("Mmm-hmm", "Oh yeah!", "Oh-oh-oh") is left out, as a person would have
 * renamed it. */
async function fileSongs(library: Library): Promise<Scenes> {
  const main = await readRun(made);
  const earlier = await Promise.all((await readdir(path.dirname(made))).filter((name) => name.startsWith("songs-")).sort()
    .map((name) => readRun(path.join(path.dirname(made), name))));
  const takes = main.events.find((event) => event.event === "store_takes");
  if (!takes) throw new Error(`STORE_SONGS_WITHOUT_TAKES: ${made} has no song with takes; make them again (engine/store_songs.py)`);
  const hero = takes.request_id;
  const of = (run: Run, name: string, id: string) => run.events.find((event) => event.event === name && event.request_id === id);
  const songsOf = (run: Run) => run.ideas.map((_, index) => `song-${index + 1}`);
  const order: [Run, string][] = [
    ...earlier.flatMap((run) => songsOf(run).filter((id) => (of(run, "song_lines", id)?.lines as unknown[] | null | undefined)?.length).map((id): [Run, string] => [run, id])),
    ...songsOf(main).filter((id) => id !== hero).map((id): [Run, string] => [main, id]),
    [main, hero], [main, String(takes.take)], [main, String(takes.redo)],
  ];
  const firstLine = (text: SongText) => text.lyrics.split("\n").find((line) => line.trim() && !line.trim().startsWith("[")) ?? "";
  // The main run's songs by their first line: an earlier run's song with the same one is the same song, made again
  // from the same seed, which the list would show twice.
  const inMain = new Set(songsOf(main).flatMap((id) => (main.texts.has(id) ? [firstLine(main.texts.get(id)!)] : [])));
  const songsSeen = new Set<string>();
  let heroSong: Song | null = null;
  const filed: Song[] = [];
  for (const [run, id] of order) {
    const done = of(run, "song_done", id);
    if (!done) continue;
    const take = run === main && id !== hero && id.startsWith(`${hero}-`);
    const text = run.texts.get(take ? hero : id)!;
    const request: SongRequest = { idea: run.ideas[Number((take ? hero : id).split("-")[1]) - 1]!, lyrics: null,
      instrumental: text.lyrics.trim() === "[Instrumental]", lengthSeconds: null, seed: null,
      songKey: take ? heroSong!.songKey : null, text: take ? text : null, nameLine: null };
    // Its title as the library writes it, which leaves out ad-libs in brackets at a line's ends (review, 2026-11-12).
    if (vocablesOnly(titleFor(request, text))) {
      if (id === hero) throw new Error(`STORE_HERO_AD_LIB_TITLE: ${hero}, the song with takes, is titled with ad-libs alone; make the store songs again`);
      continue;
    }
    if (!take && run !== main && (inMain.has(firstLine(text)) || songsSeen.has(firstLine(text)))) continue;
    if (!take) songsSeen.add(firstLine(text));
    const madeFrom: TakeSource | null = id === takes.redo ? { kind: "redo", takeMadeAt: heroSong!.madeAt, part: shortPartName(String(takes.part)), mode: "keep_beat" } : null;
    const { songId, file } = await library.start();
    await copyFile(path.join(run.folder, `${id}.flac`), file);
    let song = await library.finish(songId, {
      // As the engine now reports it (acestep_engine.make_song): a raise only of a length the person chose,
      // and these songs chose their own.
      request, text, lengthSeconds: Number(done.length_seconds), lengthRaisedFrom: null,
      linesBeyondLength: Number(done.lines_beyond_length ?? 0), seed: Number(done.seed),
      seconds: { ...(done.seconds as SongSeconds), total: Math.round(store!.secondsPerSongSecond * Number(done.length_seconds)) },
      lines: null, fallbackTitle: null, madeFrom,
    });
    const ownLines = (of(run, "song_lines", id)?.lines ?? null) as LyricLine[] | null;
    // A redone take keeps its source's times outside the redone stretch, as the app files it (song-engine.ts).
    const lines = id === takes.redo ? redoneLineTimes(heroSong!.lines, ownLines, { start: Number(takes.start), end: Number(takes.end) }) : ownLines;
    if (lines) song = (await library.setLines(song, lines)) ?? song;
    const heard = of(run, "song_heard", id);
    if (heard) {
      const heardLines = heard.lines as HeardLine[] | null;
      const timedByHearing = linesTimedByHearing(song.lines, heardLines);
      if (timedByHearing) song = (await library.setLines(song, timedByHearing)) ?? song;
      song = (await library.setHeard(song, { heard: heardLines, mostlyUnheard: heard.mostly_unheard === true, littleSinging: heard.little_singing === true })) ?? song;
    }
    if (run === main && id === hero) heroSong = song;
    filed.push(song);
    await new Promise((resolve) => setTimeout(resolve, 20)); // each take its own moment, as they'd be made
  }
  // As the window counts them (studio-view.ts › heardNotes).
  const linesNotSung = new Map(filed.map((song) => [song.title, song.heard?.filter(heardSkipped).length ?? 0]));
  // Played: a song of one take whose first line was timed, so its lit line shows under its title, the one that
  // sang the most, then the best timed of them.
  const timedLines = (song: Song) => song.lines?.filter((line) => line.start !== null).length ?? 0;
  const others = filed.filter((song) => song.songKey !== heroSong!.songKey && timedLines(song) > 0);
  const firstTimed = others.filter((song) => song.lines![0]!.start !== null);
  const played = (firstTimed.length ? firstTimed : others).sort((first, second) =>
    linesNotSung.get(first.title)! - linesNotSung.get(second.title)! || timedLines(second) - timedLines(first))[0]!;
  return { takesTitle: heroSong!.title, playedTitle: played.title, linesNotSung };
}

interface OpenApp {
  running: ElectronApplication;
  page: Page;
  session: CDPSession; // Chromium's own, which sizes the page and takes its pictures
}

async function launch(environment: Record<string, string>): Promise<OpenApp> {
  const running = await electron.launch({ executablePath: electronProgram(), args: [appFolder], env: electronEnvironment(environment) as Record<string, string> });
  const page = await running.firstWindow();
  // The store's size drawn whatever the screen holds: GitHub's Windows machine has a smaller one than the window.
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setDeviceMetricsOverride", { width: store!.width, height: store!.height, deviceScaleFactor: store!.scale, mobile: false });
  return { running, page, session };
}

async function shoot({ running, page, session }: OpenApp, scene: string): Promise<void> {
  // The list at its top: a song picked further down left it scrolled, its card's top edge cut off.
  await page.evaluate(() => document.querySelector(".column-songs")?.scrollTo({ top: 0 })); // none on the setup screen
  await endOnWholeLines(page);
  // An untimed part, drawn dashed and grey, looks disabled to a store's viewer (scene 4 of 0.1.30's set,
  // 2026-11-12): a picture showing one fails here.
  const untimed = await page.evaluate(() => [...document.querySelectorAll(".parts .part.untimed")].filter((part) => {
    const box = part.getBoundingClientRect();
    const column = part.closest(".column-song")?.getBoundingClientRect();
    return box.height > 0 && (!column || (box.bottom > column.top && box.top < column.bottom));
  }).length);
  if (untimed) throw new Error(`STORE_PICTURE_UNTIMED_PART: ${scene} shows ${untimed} untimed part(s); pick a song whose parts are all timed`);
  // The pointer parked where nothing answers it: left where the scene last pressed, it showed a link or a chip
  // hovered as the column scrolled under it (2026-11-12).
  await page.mouse.move(0, 0);
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await running.evaluate(({ nativeTheme }, chosen) => { nativeTheme.themeSource = chosen; }, theme);
    await page.waitForTimeout(400);
    const file = path.join(out, `${scene}-${theme}.png`);
    // Taken by Chromium at the size it was given: Playwright's own picture is at the screen's scale, which
    // made the Mac's half their size.
    const picture = Buffer.from(((await session.send("Page.captureScreenshot", { format: "png" })) as { data: string }).data, "base64");
    await writeFile(file, picture);
    // A PNG's width and height are in its header: a picture of another size fails here, not at the store.
    const header = picture.subarray(16, 24);
    const [width, height] = [header.readUInt32BE(0), header.readUInt32BE(4)];
    if (width !== Math.round(store!.width * store!.scale) || height !== Math.round(store!.height * store!.scale)) {
      throw new Error(`STORE_PICTURE_WRONG_SIZE: ${file} is ${width}×${height}, not ${store!.width * store!.scale}×${store!.height * store!.scale}`);
    }
  }
  // What endOnWholeLines hid at a column's foot comes back for the next scene.
  await page.evaluate(() => {
    for (const hidden of document.querySelectorAll<HTMLElement>("[data-store-hidden]")) {
      hidden.style.visibility = "";
      delete hidden.dataset.storeHidden;
    }
  });
}

/** No column's edge cuts through a line of text or a control: a column ending through a line's letters looks broken
 * in a picture (2026-11-12). A column its scene left at its top stays there, so the three columns'
 * tops line up, and what the foot would cut is hidden for the picture (shoot() shows it again); a column the scene
 * scrolled is scrolled on, as little as it takes for neither edge to cut. Measured line by line, so a paragraph may
 * end between its lines. */
async function endOnWholeLines(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const column of document.querySelectorAll<HTMLElement>(".column-make, .column-song, .column-songs")) {
      const start = column.scrollTop;
      column.scrollTop = 0;
      const origin = column.getBoundingClientRect().top + column.clientTop;
      const boxes: { top: number; bottom: number; owner: HTMLElement }[] = [];
      const add = (rect: DOMRect, owner: HTMLElement) => {
        if (rect.height > 0) boxes.push({ top: rect.top - origin, bottom: rect.bottom - origin, owner });
      };
      const range = document.createRange();
      const texts = document.createTreeWalker(column, NodeFilter.SHOW_TEXT);
      for (let node = texts.nextNode(); node; node = texts.nextNode()) {
        // A field's own text is drawn inside its box, which is measured whole below.
        if (!node.textContent?.trim() || node.parentElement?.closest("select, textarea")) continue;
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) add(rect, node.parentElement!);
      }
      for (const control of column.querySelectorAll<HTMLElement>("button, input, select, textarea, .part")) add(control.getBoundingClientRect(), control);
      const cutAt = (edge: number) => boxes.filter((box) => box.top < edge - 1 && box.bottom > edge + 1);
      if (start === 0) {
        // Hidden only where what's cut is a line's or a control's own element, never a section of the column.
        const cut = [...new Set(cutAt(column.clientHeight).map((box) => box.owner))];
        if (cut.every((owner) => owner.getBoundingClientRect().height < column.clientHeight / 4)) {
          for (const owner of cut) {
            owner.style.visibility = "hidden";
            owner.dataset.storeHidden = "";
          }
          continue;
        }
      }
      const furthest = column.scrollHeight - column.clientHeight;
      let chosen = start;
      for (let scroll = start; scroll <= furthest; scroll += 1) {
        if (!cutAt(scroll).length && !cutAt(scroll + column.clientHeight).length) {
          chosen = scroll;
          break;
        }
      }
      column.scrollTop = chosen;
    }
  });
}

/** The song column at its top if the lit line shows from there, or else scrolled so it does. */
async function showSongWithItsLitLine(page: Page): Promise<void> {
  await page.locator(".column-song").evaluate((column) => {
    column.scrollTop = 0;
    const lit = column.querySelector(".now-sung");
    const player = document.querySelector(".player-bar")?.getBoundingClientRect().top ?? innerHeight;
    if (lit && lit.getBoundingClientRect().bottom > player - 24) lit.scrollIntoView({ block: "center" });
  });
}

async function pause(page: Page): Promise<void> {
  await page.locator(".player-bar audio").evaluate((element: HTMLAudioElement) => element.pause());
}

/** Opens the first song, from the top of the list, not among those titled and whose parts are all timed (none
 * dashed), for a scene of its own; within the list's first `within` songs, so it shows picked without scrolling. */
interface SongPick {
  shownElsewhere: string[];
  linesNotSung: Map<string, number>;
  within?: number; // only so far down the list, which isn't scrolled, so the picked song shows in it
  // A song with no "lines weren't sung" note, its parts timed or none (an instrumental's); if none is, this one, shown
  // elsewhere. Apple's pictures have no captions, so the note read as the app failing (2026-11-12).
  withoutNoteOrElse?: string;
}

/** A song no other scene shows, with no dashed part; then the fewest lines not sung, parts shown, nearest the top. */
async function otherTimedSong(page: Page, songs: Locator, pick: SongPick): Promise<string> {
  const { shownElsewhere, linesNotSung, within = Infinity, withoutNoteOrElse } = pick;
  const others = songs.filter({ hasNotText: new RegExp(shownElsewhere.map((title) => title.slice(0, 24).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")) });
  let best: { index: number; title: string; notSung: number; parts: boolean } | null = null;
  for (let index = 0; index < Math.min(await others.count(), within); index += 1) {
    await others.nth(index).click();
    await page.waitForTimeout(600);
    if (await page.locator(".parts .part.untimed").count()) continue;
    const parts = await page.locator(".parts .part").first().isVisible();
    const title = (await others.nth(index).locator(".song-item-title").innerText()).trim();
    const notSung = linesNotSung.get(title) ?? 0;
    if (withoutNoteOrElse === undefined ? !parts : notSung > 0) continue;
    if (!best || notSung < best.notSung || (notSung === best.notSung && parts && !best.parts)) best = { index, title, notSung, parts };
  }
  if (!best && withoutNoteOrElse !== undefined) {
    await songs.filter({ hasText: withoutNoteOrElse.slice(0, 24) }).first().click();
    await page.waitForTimeout(600);
    return withoutNoteOrElse;
  }
  if (!best) throw new Error(`STORE_NO_TIMED_SONG: no song beyond ${shownElsewhere.join(", ")} has every part timed`);
  await others.nth(best.index).click();
  await page.waitForTimeout(600);
  return best.title;
}

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await rm(path.join(local, "app-data"), { recursive: true, force: true });
await rm(path.join(local, "app-songs"), { recursive: true, force: true });
const scenes = await fileSongs(new Library(path.join(local, "app-songs"), async () => {}));

// 5. Setting up, once: under way, the store copy's finished steps ticked and the models part-way down, as the
// window shows it (sent as the main process sends setup's progress).
{
  const setup = await launch({ MUSIC_REAL_ENGINE: "1" });
  await setup.page.getByRole("button", { name: "Set up" }).waitFor();
  await setup.running.evaluate(({ BrowserWindow }, [channel, status]) => BrowserWindow.getAllWindows()[0]?.webContents.send(channel, status),
    [CHANNELS.statusChanged, SETUP_UNDER_WAY] as const);
  await setup.page.locator(".steps li.current").waitFor();
  await shoot(setup, "5-setup");
  await setup.running.close();
}
await rm(path.join(local, "app-data"), { recursive: true, force: true });

// The studio, on the stand-in engine, with the card's songs in its folder.
const studio = await launch({ STAND_IN_LOAD_SECONDS: "1" });
const { running, page } = studio;
try {
  await page.getByRole("button", { name: "Make song" }).waitFor({ timeout: STUDIO_SECONDS * 1000 });
  const songs = page.locator(".column-songs li");
  await songs.first().waitFor();

  // 1. A full song, its lyrics lit as they're sung: a song of one take, played from its first timed line,
  // the column then scrolled back to its top where that line still shows, or else to the line.
  await songs.filter({ hasText: scenes.playedTitle.slice(0, 24) }).first().click();
  await page.locator(".lyrics-line.timed").first().click();
  await page.waitForTimeout(1800);
  await pause(page);
  await showSongWithItsLitLine(page);
  await shoot(studio, "1-song");

  // 3. Another take, one part redone, or the song restyled: the song with three takes, the newest its chorus
  // made again, and Restyle open beside Make another take, a style picked.
  await songs.first().click();
  await page.waitForTimeout(800);
  await pause(page);
  await page.locator(".song-actions").getByRole("button", { name: "Restyle" }).click();
  // Orchestral's words fit the box whole, and suit the song.
  await page.locator("form.restyle").getByRole("button", { name: "Orchestral" }).click();
  await page.locator("#restyle-style").evaluate((input: HTMLInputElement) => input.blur());
  // The takes in view from the column's top, the form under them running on past the window, as a column does:
  // shoot() ends it on whole lines, which on Windows' taller type scrolls the title away rather than cut it.
  await page.locator(".column-song").evaluate((column) => { column.scrollTop = 0; });
  await shoot(studio, "3-takes");
  await page.locator("form.restyle").getByRole("button", { name: "Cancel" }).click();

  // 4. Every song stays on this computer: a song near the top of the list, which isn't scrolled, with nothing dashed
  // and no note of lines not sung, else scene 1's song.
  const listedTitle = await otherTimedSong(page, songs, { shownElsewhere: [scenes.playedTitle, scenes.takesTitle],
    linesNotSung: scenes.linesNotSung, within: 5, withoutNoteOrElse: scenes.playedTitle });
  await page.locator(".column-songs").evaluate((column) => { column.scrollTop = 0; });
  await page.waitForTimeout(800);
  await pause(page);
  await shoot(studio, "4-songs");

  // 2. Describe a song, or make one for someone: Birthday picked and a name typed, the box saying the line every
  // chorus will start with (docs/features/making-songs.md); beside it a song no other scene shows, one whose lines
  // were timed, so its parts show.
  await otherTimedSong(page, songs, { shownElsewhere: [scenes.playedTitle, scenes.takesTitle, listedTitle], linesNotSung: scenes.linesNotSung });
  await pause(page);
  await page.getByRole("button", { name: "Birthday", exact: true }).click();
  await page.getByLabel("Their name").fill("Maya");
  await page.locator(".column-make").evaluate((column) => { column.scrollTop = 0; });
  await shoot(studio, "2-describe");
} catch (error) {
  // What the window showed, read where the run can't be watched (GitHub's Windows machine).
  await page.screenshot({ path: path.join(out, "failed.png") }).catch(() => undefined);
  throw error;
} finally {
  await running.close();
}
console.log(`Store screens: ${out}`);

const moved = stillBehind();
if (moved) throw new Error(moved);
