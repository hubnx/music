import { expect, it } from "vitest";
import { lrcFile, srtFile } from "../src/lyric-files.ts";

// A chorus sung again after a break (docs/features/lyrics.md › Lit as sung): it's in the files twice.
const cues = [
  { text: "Rain on the window,", start: 10.4, end: 12.8 },
  { text: "Stay", start: 13.1, end: 14.5 },
  { text: "Stay", start: 61.25, end: 62.4 },
];

it("an LRC file has each line at its start and clears a line before a break and at the end", () => {
  expect(lrcFile("Rain", "Songbrew", cues)).toBe(
    "[ti:Rain]\n[re:Songbrew]\n[00:10.40]Rain on the window,\n[00:13.10]Stay\n[00:14.50]\n[01:01.25]Stay\n[01:02.40]\n");
});

it("an SRT file has each line from start to end, never into the next", () => {
  expect(srtFile([{ text: "One", start: 3661.005, end: 3663 }, { text: "Two", start: 3662.5, end: 3664 }])).toBe(
    "1\n01:01:01,005 --> 01:01:02,500\nOne\n\n2\n01:01:02,500 --> 01:01:04,000\nTwo\n");
});
