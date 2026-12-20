/**
 * Runs the song engine for the app: sets it up once (engine/install.py), keeps its process running,
 * and turns its events into the window's status and song progress. Songs land in the Library.
 */
import { existsSync } from "node:fs";
import { totalmem } from "node:os";
import { lstat, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { wholeGigabytes } from "../src/format.ts";
import { DOWNLOAD_GIGABYTES, SETUP_STEPS, type EngineStatus, type LyricLine, type Song, type SongProgress, type SongRequest, type TakeSource } from "../src/shared/app-api.ts";
import type { EngineEvent, HeardLine, InstallEvent, RedoMode, RestyleStrength, SongText } from "../src/shared/engine-protocol.ts";
import { JsonLinesProcess } from "./json-lines-process.ts";
import { linesTimedByHearing, redoneLineTimes } from "./line-times.ts";
import type { Library } from "./library.ts";
import type { Paths } from "./paths.ts";
import { logError, errorName } from "./app-log.ts";

// What removing the downloads deletes: everything install.py and the engine put in the data folder.
const DOWNLOADED = ["ace-step", "python", "uv-cache", "models", "huggingface", "engine.json", "models-loaded"];
// Written the first time the engine is ready: from then on the models load from disk at each open, so the
// studio can show while they do, instead of flashing up during first setup's download (review, 2026-11-04).
const MODELS_LOADED = "models-loaded";
// Setup's download on this computer's system (app-api.ts › DOWNLOAD_GIGABYTES says what makes it up).
const DOWNLOAD = DOWNLOAD_GIGABYTES[process.platform === "win32" ? "windows" : process.platform === "linux" ? "linux" : process.mas ? "macAppStore" : "mac"];
const NEEDS_SETUP = { state: "needs_setup", downloadGigabytes: DOWNLOAD, memoryGigabytes: wholeGigabytes(totalmem()) } as const;
// Python's own text everywhere, logs included: Windows would use its old code page (review, 2026-11-02).
const UTF8 = { PYTHONUTF8: "1" };
type SettingUp = Extract<EngineStatus, { state: "setting_up" }>;

/** engine.json: what install.py set up, so a later version that needs more runs setup again (the
 * recognizer came in 0.1.14; a new ACE-Step commit changes the carried archive's hash). */
interface InstallRecord {
  python: string;
  aceStep: string;
  codeSha256?: string; // the carried archive's, from engine/ace-step.json; absent before 0.1.15
  recogniser?: string; // the recognizer's package, as install.py names it; absent before 0.1.15
}

interface Making {
  request: SongRequest;
  text: SongText | null;
  library: Library; // the folder the song started in, even if the person picks another meanwhile
  redo: { lines: LyricLine[] | null; stretch: { start: number; end: number } } | null; // a stretch of a take made again: its lines outside it kept
  source: { title: string; from: TakeSource } | null; // a take made from another (Redo, Restyle): it joins that song under its title
  fix: { take: Song; index: number } | null; // Fix this line: the take whose line it puts back (its seed, length and lines, for filing), and the line
}

/** A song done, its lyric times still to come (song_lines). */
interface Timing {
  song: Song;
  library: Library;
  redo: Making["redo"];
}

/** A take filed with its lines, the recognizer's hearing of it still to come (song_heard). */
interface Hearing {
  song: Song;
  library: Library;
}

export class SongEngine {
  private status: EngineStatus = NEEDS_SETUP;
  private engine: JsonLinesProcess<EngineEvent> | null = null;
  private installer: JsonLinesProcess<InstallEvent> | null = null;
  private readonly making = new Map<string, Making>();
  private readonly timing = new Map<string, Timing>();
  private readonly hearing = new Map<string, Hearing>();
  private engineEvents: Promise<void> = Promise.resolve();

  constructor(
    private readonly paths: Paths,
    private library: Library,
    private readonly announce: { status: (status: EngineStatus) => void; progress: (progress: SongProgress) => void },
    private readonly computerLanguage: string, // "en" from the system's "en-US"
  ) {}

  currentStatus(): EngineStatus {
    return this.status;
  }

  /** Setting up or making a song: work the computer shouldn't sleep through. */
  busy(): boolean {
    return this.status.state === "setting_up" || this.making.size > 0 || this.timing.size > 0;
  }

  /** Whether the app can quit without cutting work short, after waiting up to a minute for pending lyric
   * timings: quitting through one loses that song's lit lines for good, as they can't be timed again
   * (review, 2026-11-04). Setup or a song under way: no. */
  async idleSoon(): Promise<boolean> {
    for (const started = Date.now(); this.timing.size > 0 && Date.now() - started < 60_000;) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    return this.status.state !== "setting_up" && this.making.size === 0;
  }

  /** Cancels these songs and waits, up to half a minute, until the engine has let each go: a take the best take
   * first was making, before an update's restart or a new songs folder, which would otherwise wait for it. */
  async callOff(songIds: string[]): Promise<void> {
    const left = () => songIds.filter((songId) => this.making.has(songId));
    for (const songId of left()) await this.cancel(songId);
    for (const started = Date.now(); left().length && Date.now() - started < 30_000;) await new Promise((resolve) => setTimeout(resolve, 200));
  }

  useLibrary(library: Library): void {
    this.library = library;
  }

  /** The store's copy, after the person picks a songs folder: the engine, a process in the app's own sandbox, took
   * the app's reach of folders as it started, so it starts again to reach the new one (review, 2026-11-13). False,
   * changing nothing, while setup, the models' load or a song is under way. */
  async restartToReach(): Promise<boolean> {
    if (!(await this.idleSoon())) return false;
    if (this.status.state !== "ready") return true; // not running: it reaches the folder when it starts
    await this.stopProcesses();
    await this.start();
    return true;
  }

  /** At launch: straight to the engine if it's set up, otherwise wait for the person's go. A copy set up
   * by an older version first finishes its setup: install.py skips what's done and adds what's missing. */
  async start(): Promise<void> {
    await mkdir(this.paths.logs, { recursive: true });
    // What a setup is checked against: without it a setup would download for nothing, so it's said at once.
    const carried = await this.carriedCodeSha256();
    if (carried === null) return this.setStatus({ state: "failed", error: "app_damaged", detail: "engine/ace-step.json can't be read" });
    const record = await this.installRecord();
    if (!record) {
      if (this.paths.standInEngine) this.startEngine(null);
      else this.setStatus(NEEDS_SETUP);
    } else if (record.recogniser !== undefined && record.codeSha256 === carried) {
      // Set up for this version: the ACE-Step archive it carries, and the recognizer.
      this.startEngine(record);
    } else {
      await this.setUp();
    }
  }

  async setUp(): Promise<void> {
    if (this.status.state === "setting_up" || this.status.state === "ready") return;
    await this.stopProcesses(); // after a failure, whatever is left of the last try
    if (this.paths.standInEngine) return this.startEngine(null);
    // A copy carrying its engine only checks the computer before the models download: its first step is theirs.
    this.setStatus({ state: "setting_up", step: this.paths.carried ? "models" : "code", fraction: null, bytes: null, totalBytes: null });
    await mkdir(this.paths.data, { recursive: true });
    const install = path.join(this.paths.engineSource, "install.py");
    const carried = this.paths.carried;
    const installer: JsonLinesProcess<InstallEvent> = new JsonLinesProcess<InstallEvent>(
      {
        ...(carried
          // The Mac App Store's copy: its own Python checks the computer and names what it carries (install.py).
          ? { command: carried.python, args: [install, "--carried", carried.aceStep, "--into", this.paths.data], env: { ...process.env, ...UTF8, ...carriedEnvironment(this.paths) } }
          : {
            command: this.paths.uv,
            args: ["run", "--no-project", "--python", "3.12", install, "--uv", this.paths.uv, "--code", this.paths.aceStepCode, "--into", this.paths.data],
            // uv's own Python, for running install.py, stays in the data folder too. A slow connection's stall gets
            // install.py's own wait (UV_HTTP_TIMEOUT_SECONDS), not uv's 30 seconds, for this Python's download as well.
            env: { ...process.env, ...UTF8, UV_CACHE_DIR: path.join(this.paths.data, "uv-cache"), UV_PYTHON_INSTALL_DIR: path.join(this.paths.data, "python"), UV_HTTP_TIMEOUT: "300" },
          }),
        cwd: this.paths.data,
        logFile: path.join(this.paths.logs, "install.log"),
      },
      (event) => {
        if (this.installer === installer) this.onInstallEvent(event).catch((error) => this.failSetup("install_record_failed", error));
      },
      (code) => {
        if (this.installer !== installer) return; // stopped on purpose
        this.installer = null;
        if (code !== 0 && this.status.state === "setting_up") {
          this.setStatus({ state: "failed", error: "install_stopped", detail: `install.py ended with code ${code}` });
        }
      },
    );
    this.installer = installer;
    installer.start();
  }

  /** `background`: a take the best take first makes while the person listens, with no lyric timing for anyone to
   * wait behind (the hearing times its lines: line-times.ts › linesTimedByHearing). */
  async makeSong(request: SongRequest, options: { background: boolean } = { background: false }): Promise<string> {
    if (this.status.state !== "ready" || !this.engine) throw new Error("the engine isn't ready");
    const { songId, file } = await this.library.start();
    this.making.set(songId, { request, text: request.text, library: this.library, redo: null, source: null, fix: null });
    this.engine.send({
      type: "make_song", request_id: songId, output_file: file, idea: request.idea, lyrics: request.lyrics,
      instrumental: request.instrumental, length_seconds: request.lengthSeconds, seed: request.seed,
      fallback_language: this.computerLanguage, text: request.text ? takeText(request.text) : null, name_line: request.nameLine,
      time_lines: !options.background,
    });
    // Another take has its text already: its music starts at once.
    this.announce.progress(request.text ? { songId, state: "music", fraction: 0, text: request.text } : { songId, state: "writing" });
    return songId;
  }

  /** A stretch of a take made again, the rest kept: it becomes a new take of the same song. Its
   * text is the take's own, so the window shows progress from the start, as for a song's music. */
  async redoPart(take: Song, start: number, end: number, mode: RedoMode, part: string): Promise<string> {
    if (this.status.state !== "ready" || !this.engine) throw new Error("the engine isn't ready");
    const { songId, file } = await this.library.start();
    const request: SongRequest = { idea: take.idea, lyrics: take.text.lyrics, instrumental: false, lengthSeconds: take.lengthSeconds, seed: null, songKey: take.songKey, text: take.text, nameLine: null };
    this.making.set(songId, { request, text: take.text, library: this.library, redo: { lines: take.lines, stretch: { start, end } },
      source: { title: take.title, from: { kind: "redo", takeMadeAt: take.madeAt, part, mode } }, fix: null });
    this.engine.send({
      type: "redo_part", request_id: songId, output_file: file, source_file: this.library.songFile(take.id),
      caption: take.text.caption, lyrics: take.text.lyrics, language: take.text.language, bpm: take.text.bpm,
      key: take.text.key, time_signature: take.text.time_signature, length_seconds: take.lengthSeconds,
      start, end, seed: null, mode, time_lines: true,
    });
    this.announce.progress({ songId, state: "music", fraction: 0, text: take.text });
    return songId;
  }

  /** Fix this line (engine/music_engine/line_fix.py): the take's line, by its place in the hearing, put back from the
   * take's own singing of it elsewhere, only where no seam would be heard. The engine answers with the fixed take
   * (line-fixed, filed as a new take of the song, then heard as every take is) or none (line-not-fixed). */
  async fixLine(take: Song, line: { index: number; text: string }): Promise<string> {
    if (this.status.state !== "ready" || !this.engine) throw new Error("the engine isn't ready");
    if (!take.heard) throw new Error("a take is fixed by its hearing, and this one isn't heard");
    const { songId, file } = await this.library.start();
    const request: SongRequest = { idea: take.idea, lyrics: take.text.lyrics, instrumental: false, lengthSeconds: take.lengthSeconds, seed: null, songKey: take.songKey, text: take.text, nameLine: null };
    this.making.set(songId, { request, text: take.text, library: this.library, redo: null,
      source: { title: take.title, from: { kind: "line-fix", takeMadeAt: take.madeAt, line: line.text } }, fix: { take, index: line.index } });
    this.engine.send({
      type: "fix_line", request_id: songId, output_file: file, source_file: this.library.songFile(take.id), lyrics: take.text.lyrics,
      language: take.text.language, bpm: take.text.bpm, line: line.index, lines: take.lines ?? [],
      heard: take.heard.map((verdict) => ({ text: verdict.text, sung: verdict.sung })),
    });
    return songId;
  }

  /** A take made again in another style, its words, tempo, key and length kept (protocol.py › Restyle): a new
   * take of the same song, whose text is the take's with the new style. */
  async restyle(take: Song, style: string, strength: RestyleStrength): Promise<string> {
    if (this.status.state !== "ready" || !this.engine) throw new Error("the engine isn't ready");
    const { songId, file } = await this.library.start();
    const text: SongText = { ...take.text, caption: style };
    const request: SongRequest = { idea: take.idea, lyrics: null, instrumental: take.instrumental, lengthSeconds: take.lengthSeconds, seed: null,
      songKey: take.songKey, text, nameLine: null };
    this.making.set(songId, { request, text, library: this.library, redo: null,
      source: { title: take.title, from: { kind: "restyle", takeMadeAt: take.madeAt, style, strength } }, fix: null });
    this.engine.send({
      type: "restyle", request_id: songId, output_file: file, source_file: this.library.songFile(take.id), caption: style,
      lyrics: take.text.lyrics, language: take.text.language, bpm: take.text.bpm, key: take.text.key,
      time_signature: take.text.time_signature, length_seconds: take.lengthSeconds, instrumental: take.instrumental, strength, seed: null,
    });
    this.announce.progress({ songId, state: "music", fraction: 0, text });
    return songId;
  }

  cancel(songId: string): void {
    if (this.making.has(songId)) this.engine?.send({ type: "cancel", request_id: songId });
  }

  /** Stops the engine and the installer at once, then deletes what setting up downloaded; songs stay. */
  async removeDownloads(): Promise<void> {
    await this.stopProcesses(0); // a song mid-way is lost with the parts it needs
    for (const [songId, making] of [...this.making]) {
      await making.library.discard(songId);
      this.endSong(songId, { songId, state: "cancelled" });
    }
    try {
      // Retries: Windows keeps a just-closed program's files locked for a moment.
      await Promise.all(DOWNLOADED.map((name) =>
        rm(path.join(this.paths.data, name), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })));
      this.setStatus(NEEDS_SETUP);
    } catch (error) {
      this.failSetup("remove_failed", error);
    }
  }

  /** What the downloaded parts take on disk now, which removing them frees. A file counts once though
   * uv links its cache's files into the engine's environment (on Windows; macOS clones them, which
   * counts twice what's shared: a little over, never under). */
  async downloadsBytes(): Promise<number> {
    const seen = new Set<string>();
    let total = 0;
    for (const name of DOWNLOADED) {
      const top = path.join(this.paths.data, name);
      const entries = await readdir(top, { recursive: true, withFileTypes: true }).catch(() => null); // a file, or nothing
      const files = entries ? entries.filter((entry) => entry.isFile()).map((entry) => path.join(entry.parentPath, entry.name)) : [top];
      for (const stats of await Promise.all(files.map((file) => lstat(file, { bigint: true }).catch(() => null)))) {
        const key = stats && `${stats.dev}:${stats.ino}`;
        if (!stats?.isFile() || !key || seen.has(key)) continue;
        seen.add(key);
        total += Number(stats.size);
      }
    }
    return total;
  }

  /** Ends the engine and the installer, and what they started, at once: for quitting. */
  killAll(): void {
    for (const child of this.letGo()) child?.kill();
  }

  private async stopProcesses(graceMilliseconds?: number): Promise<void> {
    await Promise.all(this.letGo().map((child) => child?.stop(graceMilliseconds)));
  }

  /** The running processes, dropped so that their exits are expected, not failures to report (to a
   * window that may be closing). */
  private letGo() {
    const running = [this.engine, this.installer];
    this.engine = null;
    this.installer = null;
    this.timing.clear();
        this.hearing.clear(); // a stopped engine sends no more lines
    return running;
  }

  private async onInstallEvent(event: InstallEvent): Promise<void> {
    if (event.event === "installing") {
      const step = event.stage === "packages" ? "packages" : "code";
      this.setStatus({ state: "setting_up", step, fraction: event.fraction, bytes: event.bytes ?? null, totalBytes: null });
    } else if (event.event === "installed") {
      const codeSha256 = await this.carriedCodeSha256();
      const record: InstallRecord = { python: event.python, aceStep: event.ace_step, ...(codeSha256 ? { codeSha256 } : {}), recogniser: event.recogniser };
      await writeFile(this.paths.installRecord, JSON.stringify(record, null, 2));
      this.startEngine(record);
    } else {
      this.setStatus({ state: "failed", error: event.error, detail: event.message });
    }
  }

  private startEngine(record: InstallRecord | null): void {
    const loaded = existsSync(path.join(this.paths.data, MODELS_LOADED));
    this.setStatus({ state: "setting_up", step: loaded ? "loading" : "models", fraction: null, bytes: null, totalBytes: null });
    const engine: JsonLinesProcess<EngineEvent> = new JsonLinesProcess<EngineEvent>(
      this.engineCommand(record),
      // An engine the app has stopped may still finish a song; its events no longer count.
      (event) => {
        // In order, each handled before the next: a song's lines must find the song filed, which song_done awaits.
        if (this.engine === engine) {
          this.engineEvents = this.engineEvents.then(() => this.onEngineEvent(event)).catch((error) => logError("engine_event_failed", errorName(error)));
        }
      },
      (code) => {
        if (this.engine !== engine) return; // stopped on purpose
        this.engine = null;
        if (this.status.state !== "failed") {
          this.setStatus({ state: "failed", error: "engine_stopped", detail: `the engine ended with code ${code}` });
        }
        for (const songId of [...this.making.keys()]) this.endSong(songId, { songId, state: "failed", error: "engine_stopped" });
        this.timing.clear();
        this.hearing.clear();
      },
    );
    this.engine = engine;
    engine.start();
  }

  private engineCommand(record: InstallRecord | null) {
    const models = ["-m", "music_engine", "--models-folder", this.paths.models];
    const common = {
      cwd: this.paths.engineSource,
      logFile: path.join(this.paths.logs, "engine.log"),
    };
    const env = {
      ...process.env, ...UTF8, HF_HOME: path.join(this.paths.data, "huggingface"), TOKENIZERS_PARALLELISM: "false", PYTHONUNBUFFERED: "1",
      // The libraries ACE-Step brings may report use on their own: told not to, so what leaves the computer
      // is only setup's downloads (privacy page; the stores' privacy answers, 2026-11-05).
      HF_HUB_DISABLE_TELEMETRY: "1", DO_NOT_TRACK: "1", GRADIO_ANALYTICS_ENABLED: "False",
      // ACE-Step keeps its progress estimates under its project root, the working folder, inside the app unless
      // told: in a sealed or read-only app the write fails unseen (review, 2026-11-13). The engine names its code's
      // folder and the models' itself, so this moves nothing else.
      ACESTEP_PROJECT_ROOT: this.paths.data,
    };
    // The carried Python wherever the app is now: a store copy moved after setup still finds it.
    if (this.paths.carried) return { ...common, command: this.paths.carried.python, args: models, env: { ...env, ...carriedEnvironment(this.paths) } };
    if (record) return { ...common, command: record.python, args: models, env };
    // The stand-in ACE-Step, run by uv's Python from music/local, for building the app on any computer.
    const local = path.join(this.paths.uv, "..", "..");
    return {
      ...common,
      command: this.paths.uv,
      args: ["run", "--no-project", "--python", "3.12", "--with-requirements",
        path.join(this.paths.engineSource, "tests", "stand_in", "requirements.txt"), "python", ...models],
      env: {
        ...env,
        UV_CACHE_DIR: path.join(local, "uv-cache"),
        UV_PYTHON_INSTALL_DIR: path.join(local, "python"),
        PYTHONPATH: [this.paths.engineSource, path.join(this.paths.engineSource, "tests", "stand_in")].join(path.delimiter),
        STAND_IN_MUSIC_SECONDS: process.env.STAND_IN_MUSIC_SECONDS ?? "3",
      },
    };
  }

  private async onEngineEvent(event: EngineEvent): Promise<void> {
    switch (event.event) {
      case "loading":
        this.setStatus(event.stage === "models"
          ? { state: "setting_up", step: "models", fraction: event.fraction, bytes: event.bytes ?? null, totalBytes: event.total_bytes ?? null }
          : { state: "setting_up", step: "loading", fraction: null, bytes: null, totalBytes: null });
        return;
      case "ready":
        await writeFile(path.join(this.paths.data, MODELS_LOADED), "").catch((error) => logError("models_loaded_unwritten", error));
        this.setStatus({ state: "ready", computer: event.computer, warnings: event.warnings });
        return;
      case "failed":
        if (!event.request_id) {
          if (this.status.state !== "ready") this.setStatus({ state: "failed", error: event.error, detail: event.message });
          else logError("engine_failed", event.error, event.message);
          return;
        }
        break; // a song's failure, below
      case "song_lines":
        await this.fileLines(event.request_id, event.lines);
        return;
      case "song_heard": {
        const result = { heard: event.lines, mostlyUnheard: event.mostly_unheard ?? false, littleSinging: event.little_singing ?? false,
          unmarked: event.unmarked_lines ?? null };
        await this.fileHeard(event.request_id, result);
        return;
      }
    }
    const songId = event.request_id;
    const making = songId === undefined ? undefined : this.making.get(songId);
    if (!songId || !making) return; // not a song this app is making: an old one, or none
    // Whatever goes wrong while filing the song ends that song, so the window never waits on it.
    try {
      switch (event.event) {
        case "progress":
          if (making.text && event.stage === "music") {
            this.announce.progress({ songId, state: "music", fraction: event.fraction, text: making.text });
          }
          return;
        case "song_text": {
          const { event: _, request_id: __, ...text } = event;
          making.text = text;
          this.announce.progress({ songId, state: "music", fraction: 0, text });
          return;
        }
        case "line_fixed": {
          // The fixed take: the line laid in where it was due, so the take's line times stand; its hearing, asked for
          // now, marks it and times what the take's own times lacked.
          const take = making.fix!.take;
          const song = await making.library.finish(songId, {
            request: making.request, text: making.text!, lengthSeconds: take.lengthSeconds, seed: take.seed,
            seconds: { writing: 0, music: 0, decoding: 0, total: 0 }, lengthRaisedFrom: null, linesBeyondLength: 0,
            lines: take.lines, fallbackTitle: making.source?.title ?? null, madeFrom: making.source?.from ?? null,
          });
          this.hearing.set(songId, { song, library: making.library });
          this.engine?.send({ type: "hear", request_id: songId, file: making.library.songFile(song.id), lyrics: song.text.lyrics, language: song.text.language });
          this.endSong(songId, { songId, state: "line-fixed", song });
          return;
        }
        case "line_not_fixed":
          await making.library.discard(songId);
          await making.library.markNotFixed(making.fix!.take, making.fix!.index);
          this.endSong(songId, { songId, state: "line-not-fixed" });
          return;
        case "song_done": {
          if (!making.text) throw new Error("a song finished before its text arrived");
          // Its lines come once timed (song_lines); a redone take keeps its original's meanwhile, the part untimed.
          const song = await making.library.finish(songId, {
            request: making.request, text: making.text, lengthSeconds: event.length_seconds, seed: event.seed, seconds: event.seconds,
            lengthRaisedFrom: event.length_raised_from, linesBeyondLength: event.lines_beyond_length,
            lines: making.redo ? redoneLineTimes(making.redo.lines, null, making.redo.stretch) : null,
            fallbackTitle: making.source?.title ?? null,
            madeFrom: making.source?.from ?? null,
          });
          if (!making.request.instrumental) this.timing.set(songId, { song, library: making.library, redo: making.redo });
          this.endSong(songId, { songId, state: "done", song });
          return;
        }
        case "cancelled":
          await making.library.discard(songId);
          this.endSong(songId, { songId, state: "cancelled" });
          return;
        case "failed":
          await making.library.discard(songId);
          this.endSong(songId, { songId, state: "failed", error: event.error });
          return;
      }
    } catch (error) {
      logError("song_filing_failed", songId, errorName(error));
      this.endSong(songId, { songId, state: "failed", error: "song_filing_failed" });
    }
  }

  /** A song's lyric times, which the engine sends after the song, once no other song waits. */
  private async fileLines(songId: string, lines: LyricLine[] | null): Promise<void> {
    const timing = this.timing.get(songId);
    if (!timing) return; // a song from before the engine restarted
    this.timing.delete(songId);
    const merged = timing.redo ? redoneLineTimes(timing.redo.lines, lines, timing.redo.stretch) : lines;
    try {
      const song = await timing.library.setLines(timing.song, merged);
      if (!song) return; // the take went to the Trash meanwhile
      this.announce.progress({ songId, state: "timed", song });
      // Now that it's filed, the engine hears it in an idle moment (hearing.py): which lines were really sung.
      this.hearing.set(songId, { song, library: timing.library });
      this.engine?.send({ type: "hear", request_id: songId, file: timing.library.songFile(song.id), lyrics: song.text.lyrics, language: song.text.language });
    } catch (error) {
      logError("song_lines_filing_failed", songId, errorName(error)); // the song stays, untimed
    }
  }

  /** What the recognizer heard of a take (song_heard): kept with the take, and shown. The lines ACE-Step
   * couldn't time take their times from the hearing (line-times.ts › linesTimedByHearing). */
  private async fileHeard(songId: string, result: { heard: HeardLine[] | null; mostlyUnheard: boolean; littleSinging: boolean;
    unmarked: HeardLine[] | null }): Promise<void> {
    const { heard } = result;
    const hearing = this.hearing.get(songId);
    if (!hearing) return;
    this.hearing.delete(songId);
    try {
      // A take the hearing couldn't follow still lights the lines it heard (`unmarked`), and marks none: it keeps no hearing.
      const heardLines = linesTimedByHearing(hearing.song.lines, heard ?? result.unmarked);
      const timed = heardLines ? await hearing.library.setLines(hearing.song, heardLines) : hearing.song;
      if (!timed) return; // the take went to the Trash meanwhile
      if (heardLines) {
        const timedCount = (lines: LyricLine[] | null) => lines?.filter((line) => line.start !== null).length ?? 0;
        console.info("song_timed_by_hearing", songId, timedCount(hearing.song.lines), "to", timedCount(heardLines), "of", heardLines.length);
      }
      const song = await hearing.library.setHeard(timed, result);
      if (song) this.announce.progress({ songId, state: "heard", song }); // null: the take went to the Trash meanwhile
    } catch (error) {
      logError("song_heard_filing_failed", songId, errorName(error)); // the song stays, unmarked
    }
  }

  private endSong(songId: string, progress: SongProgress): void {
    this.making.delete(songId);
    this.announce.progress(progress);
  }

  private failSetup(error: string, cause: unknown): void {
    logError(error, cause);
    this.setStatus({ state: "failed", error, detail: String(cause) });
  }

  /** The carried archive's hash, from the pin the package carries beside it (engine/ace-step.json); null
   * where it can't be read, which installing the app again mends. */
  private async carriedCodeSha256(): Promise<string | null> {
    try {
      const pin = JSON.parse(await readFile(path.join(this.paths.engineSource, "ace-step.json"), "utf8")) as { sha256: string };
      return pin.sha256;
    } catch (error) {
      logError("ace_step_pin_unreadable", error);
      return null;
    }
  }

  /** Whether this copy is set up here, for any version: one never used has nothing new to tell (main.ts › whatsNew).
   * The stand-in engine needs no setup, so a copy run from the repo isn't. */
  /** The engine's Python where setup installed it, for the licenses view (licenses.ts); null before setup. */
  async installedPython(): Promise<string | null> {
    return (await this.installRecord())?.python ?? null;
  }

  async wasSetUp(): Promise<boolean> {
    return (await this.installRecord()) !== null;
  }

  private async installRecord(): Promise<InstallRecord | null> {
    try {
      const record = JSON.parse(await readFile(this.paths.installRecord, "utf8")) as InstallRecord;
      // The store's copy runs its carried Python wherever the app now is (engineCommand), so a copy moved after
      // setup keeps its setup (review, 2026-11-13).
      return this.paths.carried || existsSync(record.python) ? record : null;
    } catch {
      return null; // not set up yet
    }
  }

  /** Each setup status names this copy's steps (app-api.ts › SETUP_STEPS), so the screen lists only those. */
  private setStatus(status: Exclude<EngineStatus, SettingUp> | Omit<SettingUp, "steps">): void {
    this.status = status.state === "setting_up" ? { ...status, steps: SETUP_STEPS[this.paths.carried ? "carried" : "installs"] } : status;
    this.announce.status(this.status);
  }
}

/** A take's text as the engine reads it (protocol.py › SongText): the request carries the length. */
function takeText({ length_seconds: _, ...text }: SongText): Omit<SongText, "length_seconds"> {
  return text;
}

/** How the Mac App Store's copy runs its carried Python (paths.ts › carried): its packages and ACE-Step's code found by
 * path, and nothing written into the sealed app. Its bytecode comes compiled (scripts/carried-python.ts), and the
 * caches Python's libraries would keep beside their code go in the data folder. Matplotlib, which ACE-Step's
 * training screens import, is kept from looking for a screen. */
function carriedEnvironment(paths: Paths): Record<string, string> {
  if (!paths.carried) return {};
  return {
    PYTHONPATH: [paths.carried.packages, paths.carried.aceStep].join(path.delimiter),
    PYTHONDONTWRITEBYTECODE: "1", PYTHONNOUSERSITE: "1",
    NUMBA_CACHE_DIR: path.join(paths.data, "numba-cache"), MPLCONFIGDIR: path.join(paths.data, "matplotlib"), MPLBACKEND: "Agg",
  };
}
