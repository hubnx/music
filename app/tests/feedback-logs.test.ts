/**
 * The end of the app's logs that a feedback report may carry (electron/feedback-logs.ts): the privacy page's
 * promise is "never your songs, lyrics or descriptions", and a line that broke it would only show in a report
 * already sent. ACE-Step's own prints of a song's idea, caption and lyrics (seen in engine.log up to 0.1.29) are
 * the case each rule here guards.
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { logsForFeedback } from "../electron/feedback-logs.ts";
import type { Song } from "../src/shared/app-api.ts";

const song: Song = {
  id: "Sunshine in my pocket", title: "Sunshine in my pocket", idea: "an upbeat pop song about a summer road trip", instrumental: false,
  lengthSeconds: 160, seed: 7, madeAt: "2026-11-12T03:39:00Z", secondsToMake: 46, lines: null, songKey: "k", kept: false,
  lengthRaisedFrom: null, linesBeyondLength: 0, heard: null, mostlyUnheard: false, littleSinging: false, madeFrom: null, notFixedLines: [],
  text: {
    caption: "An upbeat, feel-good pop track with a distinct summer vibe. The song is built around a nylon-string guitar riff.",
    lyrics: "[Verse 1]\nSunshine in my pocket, no need to pretend\nHold on\n\n[Chorus]\nGroove with me tonight under summer skies",
    bpm: 120, key: "C major", time_signature: "4", language: "en", length_seconds: 160,
  },
};

function logs(files: Record<string, string>): string {
  const folder = mkdtempSync(path.join(tmpdir(), "songbrew-logs-"));
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(folder, name), text);
  return folder;
}

it("leaves out every line that holds a song's title, idea, caption or lyrics, a wrapped caption's too, and says how many", async () => {
  const folder = logs({
    "engine.log": [
      "2026-11-12 03:38:25 | INFO | acestep.llm_inference:create_sample_from_query - Creating sample from query: an upbeat pop song about a summer road trip...",
      "caption: An upbeat, feel-good pop track with a distinct summer vibe. The song is built",
      "  around a nylon-string guitar riff.",
      "Sunshine in my pocket, no need to pretend",
      "Groove with me tonight under summer skies",
      "2026-11-12 03:39:04,000 music_engine line_timing_believed lines=52 believable=45",
    ].join("\n"),
  });
  const shown = await logsForFeedback(folder, [song], [], 64 * 1024);
  expect(shown).toBe("--- engine.log, its last line (5 left out: they held a song's words) ---\n"
    + "2026-11-12 03:39:04,000 music_engine line_timing_believed lines=52 believable=45");
});

it("keeps the log lines a short lyric line would match: \"Hold on\" is too short to tell apart", async () => {
  const folder = logs({ "app.log": "2026-11-16T10:00:00.000Z update_check_failed Error: hold on, the server is busy" });
  expect(await logsForFeedback(folder, [song], [], 64 * 1024)).toContain("update_check_failed");
});

it("shows the home folder as ~ and a progress bar's last state", async () => {
  const home = homedir();
  const folder = logs({ "install.log": `Downloading torch\r 10%\r 55%\r100% done\nInstalled into ${home}/.local/share/Songbrew/ace-step\n` });
  expect(await logsForFeedback(folder, [], [], 64 * 1024))
    .toBe("--- install.log, its last 2 lines ---\n100% done\nInstalled into ~/.local/share/Songbrew/ace-step");
});

it("keeps each log's newest lines within its share of the room, the app's first", async () => {
  const lines = (name: string) => Array.from({ length: 400 }, (_, index) => `${name} line ${index}`).join("\n");
  const folder = logs({ "app.log": lines("app"), "install.log": lines("install"), "engine.log": lines("engine") });
  const shown = await logsForFeedback(folder, [], [], 3000);
  expect(shown.length).toBeLessThanOrEqual(3000);
  expect(shown.split("\n").filter((line) => line.startsWith("---")).map((line) => line.split(",")[0])).toEqual(["--- app.log", "--- install.log", "--- engine.log"]);
  expect(shown).toContain("app line 399");
  expect(shown).toContain("engine line 399");
  expect(shown).not.toContain("engine line 0\n");
});

it("says nothing of logs that aren't there", async () => {
  expect(await logsForFeedback(logs({}), [song], [], 64 * 1024)).toBe("");
});

it("keeps Windows' lines, which end in a carriage return before the newline", async () => {
  const folder = logs({ "engine.log": "2026-11-16 10:00:00,000 music_engine hearing_failed RuntimeError: out of memory\r\nsecond line\r\n" });
  expect(await logsForFeedback(folder, [], [], 64 * 1024))
    .toBe("--- engine.log, its last 2 lines ---\n2026-11-16 10:00:00,000 music_engine hearing_failed RuntimeError: out of memory\nsecond line");
});

it("shows a song's file by no name, however the log writes its folder", async () => {
  const songs = "/Users/john/Music/Songbrew";
  const folder = logs({ "engine.log": [
    "hearing_failed LibsndfileError: Error opening '/Users/john/Music/Songbrew/Maya.flac': System error.",
    "make_song_failed source_file=C:\\Users\\John Smith\\Music\\Songbrew\\Tea time.flac",
  ].join("\n") });
  expect(await logsForFeedback(folder, [], [songs, "C:\\Users\\John Smith\\Music\\Songbrew"], 64 * 1024)).toBe(
    "--- engine.log, its last 2 lines ---\nhearing_failed LibsndfileError: Error opening '<a song's file>': System error.\n"
    + "make_song_failed source_file=<a song's file>");
});

it("shows any home folder as ~, as Python's repr and Windows' short names write it too", async () => {
  const folder = logs({ "install.log": [
    "OSError: [Errno 13] Permission denied: 'C:\\\\Users\\\\John Smith\\\\AppData\\\\Local\\\\Songbrew'",
    "TEMP is C:\\Users\\JOHNSM~1\\AppData\\Local\\Temp",
    "cache at /home/runner/.cache/uv and /Users/someone/Library/Caches",
  ].join("\n") });
  expect(await logsForFeedback(folder, [], [], 64 * 1024)).toBe([
    "--- install.log, its last 3 lines ---",
    "OSError: [Errno 13] Permission denied: '~\\\\AppData\\\\Local\\\\Songbrew'",
    "TEMP is ~\\AppData\\Local\\Temp",
    "cache at ~/.cache/uv and ~/Library/Caches",
  ].join("\n"));
});

it("looks through a large library quickly: four words at a time, from sets", async () => {
  const library = Array.from({ length: 1000 }, (_, index) => ({ ...song, title: `Song number ${index}`, songKey: `k${index}`,
    text: { ...song.text, caption: `${song.text.caption} take ${index}`, lyrics: `${song.text.lyrics}\nLine ${index} of a long song` } }));
  const folder = logs({ "engine.log": Array.from({ length: 8000 }, (_, index) => `2026-11-16 10:00:${index} music_engine step ${index} done`).join("\n") });
  const started = performance.now();
  await logsForFeedback(folder, library, [], 64 * 1024);
  expect(performance.now() - started).toBeLessThan(1500);
});
