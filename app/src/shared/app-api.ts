/**
 * What the window may ask of the app (electron/preload.ts exposes exactly this as window.music),
 * and the shapes it gets back. The window never touches files or processes itself.
 */
import type { Computer, HeardLine, RedoMode, RestyleStrength, SongText } from "./engine-protocol.ts";
import type { ReleaseNote } from "./release-notes.ts";

/** The name a person sees, everywhere: hubnx plus the app's address word, as every Hub Nexus app is named. It was
 * Songbrew until 0.1.45 and Song Maker before 2026-11-04. */
export const APP_NAME = "hubnx Music";

/** The data folder's name (Python, ACE-Step, the models, settings and logs), kept from when the app was Songbrew:
 * renaming it would move 10 to 14 GB, and "hubnx Music" would put a space in the engine's paths on Windows and
 * Linux (the rename, 2026-11-19). electron/paths.ts sets Electron's own folder to it too. */
export const DATA_FOLDER_NAME = "Songbrew";

/** The names the default songs folder had (Music › <name>), newest first: on the first open after a rename it moves
 * to Music › APP_NAME (electron/paths.ts), once, and never over a folder already there. */
export const FORMER_NAMES = ["Songbrew", "Song Maker"] as const;

/** The version that took the name: a copy that last opened an earlier one is told, once (src/main.ts). */
export const RENAME_VERSION = "0.1.45";

/** The first version released from the public repo, at launch (12-08): a copy that opens it after an earlier one is told
 * the code is public, once (src/main.ts). It shows only once this version has lines in RELEASE_NOTES, and a test fails
 * if a later version is written while this one has none, as the note would never show; a launch under another number
 * changes it here. */
export const OPEN_SOURCE_VERSION = "0.1.49";

/** The packaged app's id, which names its records on a Mac: the working slug, not the public name,
 * because an id that changes later breaks updates and settings. */
export const APP_ID = "com.hubnx.music";

/** ACE-Step's code, as the app carries it beside the engine (engine/fetch_ace_step.py › ARCHIVE_NAME). */
export const ACE_STEP_ARCHIVE = "ace-step.tar.gz";

/** What setting up downloads on each system: the models, 7.7 GB at the pinned revisions without the
 * 1.7B text model, plus the recognizer that checks every take, 1.6 GB (engine/music_engine/models.py),
 * and the Python packages ACE-Step's lock lists for it: 3.8 GB on Windows and 4.6 GB on Linux, mostly
 * PyTorch for NVIDIA cards (on Linux, NVIDIA's libraries come as packages of their own), and 0.3 GB on an
 * Apple-chip Mac (counted by engine/count_download.py on 2026-11-04; the recognizer added 2026-11-10,
 * Linux 2026-11-11 from the lock its setups install, ACE-Step's fixes', 14.0 GB in all). The Mac App Store's
 * copy carries its packages (app/scripts/carried-python.ts), so it downloads the models and the recognizer alone.
 * The website and the guide say them too. */
export const DOWNLOAD_GIGABYTES = { mac: 10, macAppStore: 9, windows: 14, linux: 14 } as const;

/** The computer's own memory songs need, and what's comfortable: on a small card ACE-Step keeps its models in it, about
 * 11.7 GB held on an 8 GB card (engine/check_memory.py, 2026-11-17). The site's needs and the setup screen's note say
 * these; below the first, setup still goes ahead. "Or more" goes with the recommendation wherever it's said: 20 is the
 * Microsoft Store's highest choice, and leaves about 8 GB beside the engine's 11.7 for the system and a
 * browser. It was 32 until 2026-11-29, which the Store couldn't say, so the app and the Store disagreed. */
export const MEMORY_GIGABYTES = { needed: 16, recommended: 20 } as const;

/** From this much graphics memory (and always on a Mac) the recognizer stays loaded between hearings; below it, it loads
 * afresh for each (engine/music_engine/hearing.py › KEEP_RECOGNISER_FROM_GB: change both), which is most of what a press
 * of Fix this line waits for there, so its progress says so. */
export const RECOGNISER_KEPT_FROM_GB = 16;

/** A sung line of the lyrics, and when it's sung in seconds from the song's start: null where the
 * engine's timing wasn't believable (engine/music_engine/acestep_engine.py › plausible_line_times). */
export interface LyricLine {
  text: string;
  start: number | null;
  end: number | null;
}

/** What a take was made from, when not made whole (docs/features/takes-and-editing.md): a part of another
 * take made again (Redo), which way; or another take made again in another style (Restyle), how far. The
 * source take is named by when it was made, which with the song key tells takes apart through renames
 * (src/takes.ts). */
export type TakeSource =
  | { kind: "redo"; takeMadeAt: string; part: string; mode: RedoMode } // part: as the lyrics' labels give it ("Chorus 2")
  | { kind: "restyle"; takeMadeAt: string; style: string; strength: RestyleStrength }
  | { kind: "line-fix"; takeMadeAt: string; line: string }; // Fix this line: the take whose line it sang, and the line

export interface Song {
  id: string; // the file name without .flac, in the songs folder
  title: string;
  idea: string;
  instrumental: boolean;
  text: SongText;
  lengthSeconds: number;
  seed: number;
  madeAt: string; // ISO date and time
  secondsToMake: number;
  lines: LyricLine[] | null; // every sung line in order; null when the engine couldn't time the song, for an instrumental, or a song made before
  songKey: string; // the key every take of one song shares (src/takes.ts groups by it): made once, never a file name, so renames and the Trash can't break the link
  kept: boolean; // the take the person keeps, starred: at most one of a song's takes
  lengthRaisedFrom: number | null; // the length chosen, when the words needed more and the song was made longer; null when not
  linesBeyondLength: number; // sung lines even the longest song can't hold; 0 when every line fits
  heard: HeardLine[] | null; // every sung line, in order, with how many times the take sang it, once the recognizer heard it (engine/music_engine/hearing.py); null until then, for an instrumental, or when it couldn't be heard
  mostlyUnheard: boolean; // under half its checkable lines heard sung, so none are marked (an offer over it says "clearer singing")
  littleSinging: boolean; // heard, and almost no words recognized: little or no singing, made again (best-take.ts › voiceless)
  madeFrom: TakeSource | null; // a take made by Redo or Restyle: from which take, and how; null for a take made whole
  notFixedLines: number[]; // lines (by their place in the hearing) Fix this line couldn't put back: its one answer, kept with the take
}

export interface SongRequest {
  idea: string;
  lyrics: string | null; // null: written from the idea
  instrumental: boolean;
  lengthSeconds: number | null; // null: the length the song's text suggests
  seed: number | null; // null: a new take
  songKey: string | null; // another take of the song with this key (Song.songKey); null: a new song
  text: SongText | null; // another take: its song's text, so nothing is written anew; null: written from the idea
  nameLine: string | null; // the person's line, sung first in every chorus of the written lyrics (an occasion's, with their name); null: none
}

/** Another take of a song: its words, style, tempo, key and length kept, so takes compare; a new seed. Made by
 * *Make another take* and, in the background, by the best take first (src/best-take-view.ts). */
export function anotherTakeOf(song: Song): SongRequest {
  return {
    idea: song.idea,
    lyrics: null,
    instrumental: song.instrumental,
    lengthSeconds: song.lengthSeconds,
    seed: null,
    songKey: song.songKey,
    text: song.text.lyrics.trim() ? song.text : null, // blank lyrics: written anew
    nameLine: null, // its lyrics, written once, already sing any line
  };
}

/** The best take first's counts, kept on this computer for its retro and sent only in Send just my numbers. */
export interface BestTakeCounts {
  extras: number; // extra takes made in the background
  offers: number; // offers shown: another take sang more
  played: number; // offers taken up
  linesGained: number; // the lines more the offers played sang
  smallGains: number; // one line more: counted, not offered (best-take.ts › worthOffering)
}

/** Failures the person met (a setup or engine that failed, a song of theirs that failed) and the reports opened and
 * sent from one (to learn what share of failures arrive as reports), kept for the
 * retro and sent only in Send just my numbers. A background take's failure isn't the person's. */
export interface FailureCounts {
  failures: number;
  opened: number;
  sent: number;
}

/** Save as video's counts, for its retro (its brief: the share of songs made into a video, the size, the tag kept),
 * sent only in Send just my numbers. */
export interface VideoCounts {
  made: number;
  larger: number; // of those, the larger size
  tagOff: number; // of those, with the "made with" tag turned off
}

/** Fix this line's counts for its retro, sent only in Send just my numbers. */
export interface LineFixCounts {
  offered: number; // lines the button was shown beside, each take's line once
  asked: number; // of those, pressed
  fixed: number; // of those, put back
}

/** Send to your phone's counts, to know whether it's used, for the retro, sent only in Send just my numbers. */
export interface PhoneCounts {
  sessions: number; // times the code was shown
  connected: number; // phones that opened it
  played: number; // songs played on a phone
  saved: number; // files saved to a phone (an MP3 or a video)
  noPhone: number; // times no phone came within a minute and none ever did: the "can't connect" count
}

/** A network a phone can reach this computer on (electron/phone-networks.ts): its adapter's name and private address. */
export interface PhoneNetwork {
  name: string;
  address: string;
}

export interface PhoneNetworks {
  networks: PhoneNetwork[]; // none: this computer isn't on a home network
  vpn: boolean; // a VPN's adapter is up, which can keep a phone out
}

/** Send to your phone, as the window shows it (electron/phone-server.ts): off, or sharing on one address, its code's
 * address while a key is unspent, and the phones in. */
export type PhoneState =
  | { state: "off"; ended: PhoneEnd | null }
  | { state: "open"; address: string; url: string | null; phones: number; waitedLong: boolean };

/** Why sharing stopped: Stop pressed (or the window, the folder), 10 minutes unused, too many tries without the
 * code, or the server failing. */
export type PhoneEnd = "stopped" | "idle" | "refused" | "failed";

/** A file a phone asked for, made by the window as Save as MP3 and Save as video make it. */
export type PhoneFileKind = "mp3" | "video";

export interface PhoneFileAsked {
  job: string;
  songId: string;
  kind: PhoneFileKind;
}

/** A take as the phone's page gets it: what it shows and plays, nothing of how it was made. */
export type PhoneSong = Pick<Song, "id" | "title" | "lengthSeconds" | "madeAt" | "instrumental" | "lines" | "heard" | "songKey" | "kept"> & { lyrics: string };

export type SetupStep = "code" | "packages" | "models" | "loading";

/** Setup's steps, in order, as the setup screen lists them. The Mac App Store's copy carries its engine and its
 * parts (electron/paths.ts › carried), so it only downloads the models and starts up: listing the others would
 * tell Apple's reviewer it downloads code, which Apple bars (2.4.5(iv)) and it doesn't. */
export const SETUP_STEPS = {
  installs: ["code", "packages", "models", "loading"],
  carried: ["models", "loading"],
} as const satisfies Record<string, readonly SetupStep[]>;

/** What a report from the app is: feedback on the app, or a report of a song the AI made, which
 * Microsoft's policy 11.16 asks every generative AI app to offer (docs/features/feedback-and-support.md). */
export type FeedbackTopic = "feedback" | "song_report";
// A song report's subject, in place of its first line: the team sees what it is, and it carries nothing
// of the song (no title, lyrics or style), so the privacy page's "never your songs" stays true.
export const SONG_REPORT_SUBJECT = "A song report";

/** Feedback as the person writes it (electron/feedback.ts sends it to Hub Nexus). */
export interface FeedbackDraft {
  pictureId?: string; // only when the person checked the preview for this opening
  topic: FeedbackTopic;
  kind: "problem" | "idea" | null;
  message: string;
  email: string; // empty: no answer wanted
  details: string | null; // the details about this computer the person was shown, if they ticked them
  theme: "light" | "dark";
}

export type FeedbackResult = "sent" | "too_many" | "refused" | "unreachable";

/** Hub Nexus's feedback route, which the app and the site post to, and what it takes (its contract,
 * from hubnx's Platform session, 2026-11-04). */
export const FEEDBACK_URL = "https://www.hubnx.com/api/feedback";
export const FEEDBACK_LIMITS = { shortestMessage: 10, longestMessage: 5000, longestEmail: 320, longestDetails: 64 * 1024, longestSubject: 150 } as const;

/** A report as the route takes it, from the app (electron/feedback.ts) or the site
 * (site/src/feedback-form.ts): its subject the message's first line. */
export function feedbackRequest(report: {
  kind: "problem" | "idea" | null;
  message: string;
  email: string;
  context: { locale: string; theme: "light" | "dark" };
  app?: { version: string; os: string; osVersion: string; arch: string };
  screenshot?: string;
  log?: string | null; // kept beside the report, never mailed
  url?: string;
  subject?: string; // in place of the message's first line (SONG_REPORT_SUBJECT)
}): Record<string, unknown> {
  const message = report.message.trim();
  const firstLine = message.split("\n")[0]!.trim();
  const longest = FEEDBACK_LIMITS.longestSubject;
  return {
    source: "app",
    app: { name: "music", ...report.app },
    subject: report.subject ?? ((firstLine.length > longest ? `${firstLine.slice(0, longest - 1)}…` : firstLine) || APP_NAME),
    message,
    ...(report.kind ? { kind: report.kind } : {}),
    ...(report.email.trim() ? { email: report.email.trim() } : {}),
    context: report.context,
    ...(report.screenshot ? { screenshot: report.screenshot } : {}),
    ...(report.log ? { log: report.log } : {}),
    ...(report.url ? { url: report.url } : {}),
  };
}

/** A newer version (electron/updates.ts), with what it and any version between changes (release-notes.ts):
 * downloading, downloaded and ready to install, or out of the reach of a copy that can't replace itself where it
 * is, which is told where to get it. */
export type Update = { state: "downloading" | "ready" | "out_of_reach"; version: string; notes: ReleaseNote[] };

/** Who updates this copy: itself, from the website; its store; or nobody, as a copy run from its code. */
export type UpdateSource = "website" | "microsoft_store" | "mac_app_store" | "repo";

/** What a check the person asked for found (Settings › About): a newer version, none, no answer from the
 * website (offline, or the site down), or nothing to look for, on a copy that doesn't update itself. */
export type UpdateCheck =
  | { found: "update"; update: Update }
  | { found: "newest" }
  | { found: "unreachable" }
  | { found: "not_updating" };

export type EngineStatus =
  | { state: "needs_setup"; downloadGigabytes: number; memoryGigabytes: number } // the computer's own memory, for a note under MEMORY_GIGABYTES
  | { state: "setting_up"; step: SetupStep; steps: readonly SetupStep[]; fraction: number | null; bytes: number | null; totalBytes: number | null }
  | { state: "ready"; computer: Computer; warnings: string[] }
  | { state: "failed"; error: string; detail: string };

export type SongProgress =
  | { songId: string; state: "writing" }
  | { songId: string; state: "music"; fraction: number; text: SongText }
  | { songId: string; state: "done"; song: Song }
  | { songId: string; state: "timed"; song: Song } // after done: its lines, timed once no other song waited
  | { songId: string; state: "heard"; song: Song } // after timed: which lines were really sung, once the recognizer heard it
  | { songId: string; state: "cancelled" }
  | { songId: string; state: "failed"; error: string }
  // Fix this line (engine/music_engine/line_fix.py), in place of music and done: the take with its line put back from its
  // own singing, filed as a new take of the song (heard after, as every take is), or no copy passed.
  | { songId: string; state: "line-fixed"; song: Song }
  | { songId: string; state: "line-not-fixed" };

/** Send just my numbers (src/numbers-view.ts): the whole message, and when it was sent, if it was. */
export interface FirstWeekNumbers {
  message: string;
  sentAt: string | null; // ISO; once sent, it isn't offered again, so the counts aren't counted twice
}

/** The first week's count, which the studio asks about once (src/check-in.ts; electron/first-week.ts). */
export interface CheckIn {
  songs: number;
  takes: number;
}

/** The open-source licenses view's lists (electron/licenses.ts), as HTML made from the shipped files: the app's own,
 * and the Python packages' read from this computer, where they're there (carried, or installed by setup). */
export interface LicensesShown {
  builtIn: string;
  python: { from: "carried" | "setup"; html: string } | null;
  chromium: boolean;
}

export interface MusicApi {
  status(): Promise<EngineStatus>;
  setUp(): Promise<void>;
  makeSong(request: SongRequest): Promise<string>; // the new song's id for its progress
  cancel(songId: string): Promise<void>;
  songs(): Promise<Song[]>;
  rename(songId: string, title: string): Promise<Song>;
  moveToTrash(songId: string): Promise<void>; // one take
  keepTake(songId: string): Promise<void>; // stars this take of its song, unstarring the others
  redoPart(songId: string, start: number, end: number, mode: RedoMode, part: string): Promise<string>; // that part's stretch made again, as a new take of its song; the new take's id for its progress
  restyle(songId: string, style: string, strength: RestyleStrength): Promise<string>; // the take made again in that style, as a new take of its song; the new take's id
  showInFolder(songId: string): Promise<void>;
  saveCopy(songId: string, format: SaveFormat, file: Uint8Array): Promise<string | null>; // where, or null if not saved
  songsFolder(): Promise<string>;
  chooseSongsFolder(): Promise<string | null>;
  removeDownloads(): Promise<void>; // the window asks first
  downloadsBytes(): Promise<number>; // what the downloaded parts take on disk, which removing them frees
  openWebsite(page: WebsitePage): Promise<void>;
  appVersion(): Promise<string>;
  update(): Promise<Update | null>; // a newer version, or null
  onUpdate(listener: (update: Update | null) => void): () => void; // null once a download failed: the next check tries again
  installUpdate(): Promise<boolean>; // quits, installs it and opens the new version; false, doing nothing, during setup or a song
  updateSource(): Promise<UpdateSource>;
  checkForUpdates(): Promise<UpdateCheck>;
  onCheckForUpdatesAsked(listener: () => void): () => void; // the Mac's app menu, Check for Updates…
  licenses(): Promise<LicensesShown>; // the open-source licenses, offline (electron/licenses.ts)
  openLicenseSource(url: string): Promise<void>; // a "Source code" link the licenses view was given, in the browser
  openChromiumNotices(): Promise<void>; // Chromium's notices, the file Electron ships beside the app
  onLicensesAsked(listener: () => void): () => void; // the Mac's Help menu, Open-source Licenses
  whatsNew(): Promise<ReleaseNote[]>; // what changed, once, on a new version's first open (main.ts); none after
  songsFolderMoved(): Promise<boolean>; // whether the songs folder in use moved to the new name at this start (paths.ts)
  captureFeedbackPicture(): Promise<{ id: string; url: string } | null>;
  releaseFeedbackPicture(id: string): Promise<void>;
  feedbackDetails(): Promise<string>; // what "Include details about this computer" adds, to show before sending
  checkIn(): Promise<CheckIn | null>; // the first week's count once seven days have passed, the one time it's asked for; null otherwise
  firstWeekNumbers(theme: "light" | "dark"): Promise<FirstWeekNumbers | null>; // Send just my numbers' whole message (electron/feedback.ts › numbersMessage); null with no first week to count
  sendFirstWeekNumbers(): Promise<FeedbackResult>; // sends exactly the message firstWeekNumbers last gave, and records it sent
  makeExtraTake(songId: string): Promise<string>; // the best take first: another take of this one in the background; its id for its progress
  claimTake(songId: string): Promise<void>; // an extra take made the person's own, by Make another take (counted in the first week then)
  noteBestTake(event: "offered" | "played" | "small", moreLines: number): Promise<void>; // the counts the retro reads (BestTakeCounts)
  fixLine(songId: string, index: number): Promise<string>; // Fix this line on that take, the line by its place in the hearing, from the take's own singing of it elsewhere (sung-elsewhere.ts); its id for its progress (line-fixed, line-not-fixed)
  noteLineFix(event: "offered" | "asked"): Promise<void>; // the button shown beside a line, or pressed (LineFixCounts); a fix is counted where it's made
  noteLyricVideo(made: { size: "phone" | "larger"; tag: boolean }): Promise<void>; // a video made (VideoCounts)
  noteFailureReport(event: "opened" | "sent"): Promise<void>; // a report opened or sent from a failure (FailureCounts); the failures are counted where they happen
  phoneNetworks(): Promise<PhoneNetworks>; // where a phone could reach this computer
  phoneStart(address: string, songId: string | null): Promise<PhoneState>; // shares on that address, a code whose phone opens on that song (or the list)
  phoneAnotherPhone(songId: string | null): Promise<PhoneState>; // a new code, for one more phone
  phoneStop(): Promise<void>;
  phoneState(): Promise<PhoneState>;
  onPhone(listener: (state: PhoneState) => void): () => void;
  onPhoneFileAsked(maker: (asked: PhoneFileAsked, progress: (fraction: number) => void) => Promise<Uint8Array>): () => void; // the window makes what a phone asks for
  sendFeedback(draft: FeedbackDraft): Promise<FeedbackResult>;
  onStatus(listener: (status: EngineStatus) => void): () => void;
  onSongProgress(listener: (progress: SongProgress) => void): () => void;
}

/** The messages between the window and the app's main process: electron/preload.ts and main.ts. */
export const CHANNELS = {
  status: "music:status",
  setUp: "music:set-up",
  makeSong: "music:make-song",
  cancel: "music:cancel",
  songs: "music:songs",
  rename: "music:rename",
  moveToTrash: "music:move-to-trash",
  keepTake: "music:keep-take",
  redoPart: "music:redo-part",
  restyle: "music:restyle",
  showInFolder: "music:show-in-folder",
  saveCopy: "music:save-copy",
  songsFolder: "music:songs-folder",
  chooseSongsFolder: "music:choose-songs-folder",
  removeDownloads: "music:remove-downloads",
  downloadsBytes: "music:downloads-bytes",
  openWebsite: "music:open-website",
  appVersion: "music:app-version",
  statusChanged: "music:status-changed",
  update: "music:update",
  updateChanged: "music:update-changed",
  installUpdate: "music:install-update",
  updateSource: "music:update-source",
  checkForUpdates: "music:check-for-updates",
  checkForUpdatesAsked: "music:check-for-updates-asked",
  licenses: "music:licenses",
  openLicenseSource: "music:open-license-source",
  openChromiumNotices: "music:open-chromium-notices",
  licensesAsked: "music:licenses-asked",
  whatsNew: "music:whats-new",
  songsFolderMoved: "music:songs-folder-moved",
  captureFeedbackPicture: "music:capture-feedback-picture",
  releaseFeedbackPicture: "music:release-feedback-picture",
  feedbackDetails: "music:feedback-details",
  checkIn: "music:check-in",
  firstWeekNumbers: "music:first-week-numbers",
  sendFirstWeekNumbers: "music:send-first-week-numbers",
  makeExtraTake: "music:make-extra-take",
  claimTake: "music:claim-take",
  noteBestTake: "music:note-best-take",
  fixLine: "music:fix-line",
  noteLineFix: "music:note-line-fix",
  noteFailureReport: "music:note-failure-report",
  noteLyricVideo: "music:note-lyric-video",
  phoneNetworks: "music:phone-networks",
  phoneStart: "music:phone-start",
  phoneAnotherPhone: "music:phone-another-phone",
  phoneStop: "music:phone-stop",
  phoneState: "music:phone-state",
  phoneChanged: "music:phone-changed",
  phoneFileAsked: "music:phone-file-asked",
  phoneFileProgress: "music:phone-file-progress",
  phoneFileMade: "music:phone-file-made",
  sendFeedback: "music:send-feedback",
  songProgress: "music:song-progress",
} as const;

/** The only outside pages the app opens, each in the browser; the Microsoft Store's page in the Store's own app. */
export const WEBSITE_PAGES = {
  home: "https://music.hubnx.com/",
  download: "https://music.hubnx.com/#download",
  computers: "https://music.hubnx.com/#computers",
  hubNexus: "https://hubnx.com/",
  licenses: "https://music.hubnx.com/licenses/",
  privacy: "https://music.hubnx.com/privacy/",
  terms: "https://music.hubnx.com/terms/",
  yourSongs: "https://music.hubnx.com/#your-songs", // the full answer to who owns a song (words › rights)
  github: "https://github.com/hubnx/music", // the open-source note's (words › openSource), from launch
  microsoftStore: "ms-windows-store://pdp/?productid=9NRK3273LC0F", // a Store copy's updates
  macAppStore: "https://apps.apple.com/app/id6831317493", // the listing, live 2026-12-15; the site's Mac card links it
} as const;
export type WebsitePage = keyof typeof WEBSITE_PAGES;

/** What a song saves as, each named in the save dialog: the song itself, or its timed lyrics (lyric-files.ts). */
export const SAVE_FORMATS = { mp3: "MP3", wav: "WAV", lrc: "LRC lyrics", srt: "SRT subtitles", mp4: "MP4 video" } as const;
export type SaveFormat = keyof typeof SAVE_FORMATS;

/** Where the website keeps the example songs, which its home page plays and the setup screen streams (the
 * window's content policy lets this folder alone play: src/index.html). */
export const EXAMPLES_URL = "https://music.hubnx.com/examples/";

/** Songs Songbrew made on a rented card, each the take that sang the most of its three
 * (engine/example_songs.py, encoded by site/scripts/example-songs.ts and
 * uploaded with the site); the title is the run's, which finds the take. Shown on the site and the
 * setup screen, so reviewers and visitors without a suitable computer hear it work (docs/features/first-run.md). */
export const EXAMPLE_SONGS = [
  { title: "Summer road trip", style: "Upbeat pop", file: "summer-road-trip.mp3" },
  { title: "Coming home", style: "Acoustic ballad", file: "coming-home.mp3" },
  { title: "Never give up", style: "Rock anthem", file: "never-give-up.mp3" },
  { title: "Bajo la luna", style: "Latin pop, sung in Spanish", file: "bajo-la-luna.mp3" },
  { title: "Happy birthday, Maya", style: "A birthday song with her name in it", file: "happy-birthday-maya.mp3" },
  { title: "Study piano", style: "Piano, no singing", file: "study-piano.mp3" },
] as const;

/** song://library/<id> plays a song from the songs folder (electron/library.ts serves it). */
export function songUrl(songId: string): string {
  return `song://library/${encodeURIComponent(songId)}`;
}
