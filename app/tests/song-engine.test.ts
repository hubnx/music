/**
 * The main process and the real engine process together, on the stand-in ACE-Step: the test that
 * keeps src/shared/engine-protocol.ts true to engine/music_engine/protocol.py.
 */
import { existsSync } from "node:fs";
import { link, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Library } from "../electron/library.ts";
import type { Paths } from "../electron/paths.ts";
import { SongEngine } from "../electron/song-engine.ts";
import type { EngineStatus, SongProgress } from "../src/shared/app-api.ts";

const music = path.resolve(import.meta.dirname, "..", "..");
const uv = path.join(music, "local", "tools", "uv");

let folder: string;
let paths: Paths;
let engine: SongEngine;
let statuses: EngineStatus[];
let progress: SongProgress[];

beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "music-engine-"));
  paths = {
    data: path.join(folder, "data"),
    models: path.join(folder, "data", "models"),
    defaultSongs: path.join(folder, "songs"),
    settings: path.join(folder, "data", "settings.json"),
    installRecord: path.join(folder, "data", "engine.json"),
    logs: path.join(folder, "data", "logs"),
    engineSource: path.join(music, "engine"),
    aceStepCode: path.join(music, "local", "ace-step", "ace-step.tar.gz"),
    uv,
    carried: null,
    standInEngine: true, songsFolderMovedFrom: null,
  };
  statuses = [];
  progress = [];
  process.env.STAND_IN_MUSIC_SECONDS = "0.5";
  engine = new SongEngine(paths, new Library(paths.defaultSongs, async () => {}), {
    status: (status) => statuses.push(status),
    progress: (update) => progress.push(update),
  }, "en");
});

afterEach(async () => {
  engine.killAll();
  // Retried: the engine, killed without a wait, can still be writing a song as its folder goes (ENOTEMPTY under load).
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

async function until<Value>(find: () => Value | undefined, what: string): Promise<Value> {
  for (let waited = 0; waited < 60_000; waited += 100) {
    const found = find();
    if (found !== undefined) return found;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`waited a minute for ${what}; statuses: ${JSON.stringify(statuses)}`);
}

it.skipIf(!existsSync(uv))("sets up, makes a song into the library, and cancels one", { timeout: 120_000 }, async () => {
  await engine.start();
  const ready = await until(() => statuses.find((status) => status.state === "ready"), "ready");
  expect(ready).toMatchObject({ state: "ready", computer: { kind: "nvidia", name: "Stand-in GPU" }, warnings: [] });

  const songId = await engine.makeSong({ idea: "a song about rain", lyrics: null, instrumental: false, lengthSeconds: null, seed: 3, songKey: null, text: null, nameLine: null });
  const done = await until(() => progress.find((update) => update.songId === songId && update.state === "done"), "the song");
  const states = progress.filter((update) => update.songId === songId).map((update) => update.state);
  expect(states[0]).toBe("writing");
  expect(states).toContain("music");
  expect(done.state === "done" && done.song).toMatchObject({ title: "On the open road", seed: 3, lengthSeconds: 150, lines: null });
  // The lyrics follow the singing: every sung line timed after the song, once no other waits, and filed with it.
  const timed = await until(() => progress.find((update) => update.songId === songId && update.state === "timed"), "the song's lines");
  if (timed.state !== "timed") throw new Error("not the song's lines");
  expect(timed.song.lines?.map((line) => line.text)).toEqual(["On the open road", "With the windows down", "Sing it loud"]);
  expect((await new Library(path.join(folder, "songs"), async () => {}).song(timed.song.id)).lines).toEqual(timed.song.lines);

  const cancelled = await engine.makeSong({ idea: "x", lyrics: null, instrumental: false, lengthSeconds: null, seed: null, songKey: null, text: null, nameLine: null });
  await until(() => progress.find((update) => update.songId === cancelled && update.state === "music"), "the second song's lyrics");
  engine.cancel(cancelled);
  await until(() => progress.find((update) => update.songId === cancelled && update.state === "cancelled"), "the cancel");
});

it.skipIf(!existsSync(uv))("Fix this line goes through the engine and, with no copy heard in place, files nothing", { timeout: 180_000 }, async () => {
  // The skipped line is sung again later, so its copy is laid in and heard; the stand-in recognizer hears none of a take
  // it didn't make, so the copy isn't heard in place and the engine answers line-not-fixed, the pending take let go
  // (engine/music_engine/line_fix.py).
  process.env.STAND_IN_SKIP_LINE = "2";
  process.env.STAND_IN_FULL_LENGTH = "1"; // a take as long as its lines, as a real one is
  process.env.STAND_IN_LYRICS = "[Verse]\nOn the open road\nWith the windows down\n[Chorus]\nSing it loud\nWith the windows down";
  try {
    await engine.start();
    await until(() => statuses.find((status) => status.state === "ready"), "ready");
    const songId = await engine.makeSong({ idea: "a song about rain", lyrics: null, instrumental: false, lengthSeconds: null, seed: 3, songKey: null, text: null, nameLine: null });
    const heard = await until(() => progress.find((update) => update.songId === songId && update.state === "heard"), "the hearing");
    if (heard.state !== "heard") throw new Error("not the hearing");
    expect(heard.song.heard?.map((line) => line.sung)).toEqual([1, 0, 1, 1]);
    const library = new Library(path.join(folder, "songs"), async () => {});
    const before = (await library.list()).length;
    const fixing = await engine.fixLine(heard.song, { index: 1, text: "With the windows down" });
    const ended = await until(() => progress.find((update) => update.songId === fixing && ["line-not-fixed", "line-fixed", "failed"].includes(update.state)), "the fix's answer");
    if (ended.state === "failed") console.error((await readFile(path.join(paths.logs, "engine.log"), "utf8").catch(() => "(no engine log)")).slice(-3000));
    expect(ended).toEqual({ songId: fixing, state: "line-not-fixed" });
    // Its copy, the line sung fourth, was looked at: laid in and refused, or skipped and why (the stand-in's sample decides).
    const log = await readFile(path.join(paths.logs, "engine.log"), "utf8");
    if (!/line_fix_copy line=2 copy=4 (measured rejected|rejected|skipped)=/.test(log)) console.error(log.slice(-4000));
    expect(log).toMatch(/line_fix_copy line=2 copy=4 (measured rejected|rejected|skipped)=/);
    expect((await library.list()).length).toBe(before); // nothing filed
    // Its one answer kept with the take, so the button doesn't come back after a restart.
    expect((await library.song(heard.song.id)).notFixedLines).toEqual([1]);
  } finally {
    delete process.env.STAND_IN_SKIP_LINE;
    delete process.env.STAND_IN_FULL_LENGTH;
    delete process.env.STAND_IN_LYRICS;
  }
});

it.skipIf(!existsSync(uv))("quitting ends the engine without reporting a failure", { timeout: 120_000 }, async () => {
  await engine.start();
  await until(() => statuses.find((status) => status.state === "ready"), "ready");
  engine.killAll();
  await new Promise((resolve) => setTimeout(resolve, 1000)); // the killed process's exit arrives
  expect(statuses.at(-1)).toMatchObject({ state: "ready" });
});

it.skipIf(process.platform === "win32")("a copy set up by an older version runs setup again before the engine; one set up by this version doesn't", { timeout: 60_000 }, async () => {
  // engine.json from before 0.1.15 names no recognizer, so install.py runs again (it skips what's done and
  // adds what's missing) instead of the engine the record names. A uv standing in answers as the installer
  // does on a computer it refuses; the engine the record names is node, which can't run the engine.
  const fakeUv = path.join(folder, "uv");
  await writeFile(fakeUv, '#!/bin/sh\necho \'{"event": "installing", "stage": "code", "fraction": null}\'\necho \'{"event": "failed", "error": "unsupported_computer", "message": "a uv standing in for install.py"}\'\nexit 2\n', { mode: 0o755 });
  const sha256 = (JSON.parse(await readFile(path.join(music, "engine", "ace-step.json"), "utf8")) as { sha256: string }).sha256;
  const outcomes: string[] = [];
  for (const record of [
    { python: process.execPath, aceStep: path.join(folder, "ace-step") },
    { python: process.execPath, aceStep: path.join(folder, "ace-step"), codeSha256: sha256, recogniser: "mlx-whisper==0.4.3" },
  ]) {
    await mkdir(paths.data, { recursive: true });
    await writeFile(paths.installRecord, JSON.stringify(record));
    statuses = [];
    engine.killAll();
    engine = new SongEngine({ ...paths, uv: fakeUv, standInEngine: false }, new Library(paths.defaultSongs, async () => {}),
      { status: (status) => statuses.push(status), progress: (update) => progress.push(update) }, "en");
    await engine.start();
    const ended = await until(() => statuses.find((status) => status.state === "failed"), "the setup or the engine to end");
    outcomes.push(ended.state === "failed" ? ended.error : ended.state);
  }
  expect(outcomes).toEqual(["unsupported_computer", "engine_stopped"]);
});

it.skipIf(!existsSync(uv))("a take ACE-Step couldn't time takes its line times from the recognizer's hearing", { timeout: 120_000 }, async () => {
  process.env.STAND_IN_FAIL_TIMING = "1";
  try {
    await engine.start();
    await until(() => statuses.find((status) => status.state === "ready"), "ready");
    const songId = await engine.makeSong({ idea: "a song about rain", lyrics: null, instrumental: false, lengthSeconds: null, seed: 3, songKey: null, text: null, nameLine: null });
    const heard = await until(() => progress.find((update) => update.songId === songId && update.state === "heard"), "the hearing");
    if (heard.state !== "heard") throw new Error("not the hearing");
    // The stand-in recognizer hears each line from 5 s, a word every half second and a second between lines.
    expect(heard.song.lines).toEqual([
      { text: "On the open road", start: 5, end: 6.9 },
      { text: "With the windows down", start: 8, end: 9.9 },
      { text: "Sing it loud", start: 11, end: 12.4 },
    ]);
  } finally {
    delete process.env.STAND_IN_FAIL_TIMING;
  }
});

it("measures what removing the downloads would free, each file once", async () => {
  const data = path.join(folder, "data");
  await mkdir(path.join(data, "models", "vae"), { recursive: true });
  await writeFile(path.join(data, "models", "vae", "model.safetensors"), Buffer.alloc(1000));
  await mkdir(path.join(data, "uv-cache"), { recursive: true });
  await writeFile(path.join(data, "uv-cache", "torch.so"), Buffer.alloc(500));
  // As uv links its cache's files into the engine's environment: the same file, which removing frees once.
  await mkdir(path.join(data, "ace-step", ".venv"), { recursive: true });
  await link(path.join(data, "uv-cache", "torch.so"), path.join(data, "ace-step", ".venv", "torch.so"));
  await writeFile(path.join(data, "settings.json"), "{}"); // the person's settings, which removing keeps
  expect(await engine.downloadsBytes()).toBe(1500);
});

it.skipIf(!existsSync(uv))("redoing a part of a song comes back as a new take of the same song", { timeout: 120_000 }, async () => {
  await engine.start();
  await until(() => statuses.find((status) => status.state === "ready"), "ready");
  const first = await engine.makeSong({ idea: "a song about rain", lyrics: null, instrumental: false, lengthSeconds: null, seed: 3, songKey: null, text: null, nameLine: null });
  const made = await until(() => progress.find((update) => update.songId === first && update.state === "done"), "the song");
  const take = made.state === "done" ? made.song : null;
  if (!take) throw new Error("the song didn't finish");
  const redo = await engine.redoPart(take, 30, 50, "keep_beat", "Chorus");
  const redone = await until(() => progress.find((update) => update.songId === redo && update.state === "done"), "the redo");
  expect(redone.state === "done" && redone.song).toMatchObject({ songKey: take.songKey, title: take.title, text: take.text,
    madeFrom: { kind: "redo", takeMadeAt: take.madeAt, part: "Chorus", mode: "keep_beat" } });
});

it.skipIf(!existsSync(uv))("a restyled take is a new take of the same song, in the new style, saying where it came from", { timeout: 120_000 }, async () => {
  await engine.start();
  await until(() => statuses.find((status) => status.state === "ready"), "ready");
  const first = await engine.makeSong({ idea: "a song about rain", lyrics: null, instrumental: false, lengthSeconds: null, seed: 3, songKey: null, text: null, nameLine: null });
  const made = await until(() => progress.find((update) => update.songId === first && update.state === "done"), "the song");
  const take = made.state === "done" ? made.song : null;
  if (!take) throw new Error("the song didn't finish");
  const restyled = await engine.restyle(take, "acoustic folk, fingerpicked guitar", "close");
  expect(progress.find((update) => update.songId === restyled)?.state).toBe("music"); // nothing to write first
  const done = await until(() => progress.find((update) => update.songId === restyled && update.state === "done"), "the restyle");
  expect(done.state === "done" && done.song).toMatchObject({ songKey: take.songKey, title: take.title,
    text: { ...take.text, caption: "acoustic folk, fingerpicked guitar" },
    madeFrom: { kind: "restyle", takeMadeAt: take.madeAt, style: "acoustic folk, fingerpicked guitar", strength: "close" } });
});

it.skipIf(!existsSync(uv))("another take keeps its song's text and starts its music at once", { timeout: 120_000 }, async () => {
  await engine.start();
  await until(() => statuses.find((status) => status.state === "ready"), "ready");
  const first = await engine.makeSong({ idea: "a song about rain", lyrics: null, instrumental: false, lengthSeconds: null, seed: 3, songKey: null, text: null, nameLine: null });
  const made = await until(() => progress.find((update) => update.songId === first && update.state === "done"), "the song");
  const take = made.state === "done" ? made.song : null;
  if (!take) throw new Error("the song didn't finish");
  const again = await engine.makeSong({ idea: take.idea, lyrics: null, instrumental: false, lengthSeconds: take.lengthSeconds, seed: null, songKey: take.songKey, text: take.text, nameLine: null });
  // Waited for, not read at once: on a loaded computer the first event can come after the request returns.
  const firstUpdate = await until(() => progress.find((update) => update.songId === again), "its first progress");
  expect(firstUpdate.state).toBe("music"); // nothing to write first
  const done = await until(() => progress.find((update) => update.songId === again && update.state === "done"), "the take");
  expect(done.state === "done" && done.song).toMatchObject({ songKey: take.songKey, title: take.title, text: take.text });
});

it.skipIf(!existsSync(uv))("removing the downloads mid-song ends the song and comes back to setup", { timeout: 120_000 }, async () => {
  process.env.STAND_IN_MUSIC_SECONDS = "5";
  await engine.start();
  await until(() => statuses.find((status) => status.state === "ready"), "ready");
  const songId = await engine.makeSong({ idea: "x", lyrics: null, instrumental: false, lengthSeconds: null, seed: null, songKey: null, text: null, nameLine: null });
  await until(() => progress.find((update) => update.songId === songId && update.state === "music"), "the lyrics");
  await engine.removeDownloads();
  expect(progress.at(-1)).toMatchObject({ songId, state: "cancelled" });
  expect(statuses.at(-1)).toMatchObject({ state: "needs_setup" });
  expect(engine.busy()).toBe(false);
});

it.skipIf(!existsSync(uv))("a song finishes in the folder it started in, if the person picks another meanwhile", { timeout: 120_000 }, async () => {
  process.env.STAND_IN_MUSIC_SECONDS = "2";
  await engine.start();
  await until(() => statuses.find((status) => status.state === "ready"), "ready");
  const songId = await engine.makeSong({ idea: "x", lyrics: null, instrumental: false, lengthSeconds: null, seed: 1, songKey: null, text: null, nameLine: null });
  engine.useLibrary(new Library(path.join(folder, "elsewhere"), async () => {}));
  await until(() => progress.find((update) => update.songId === songId && update.state === "done"), "the song");
  expect((await readdir(path.join(folder, "songs"))).filter((name) => !name.startsWith("."))).toHaveLength(2);
});
