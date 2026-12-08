import { expect, it } from "vitest";
import { fixableLine } from "../src/shared/sung-elsewhere.ts";
import type { LyricLine } from "../src/shared/app-api.ts";
import type { HeardLine } from "../src/shared/engine-protocol.ts";

// A verse whose second line comes back as the chorus's last; the verse's copy was skipped.
const heard: HeardLine[] = [
  { text: "On the open road", sung: 1, passes: [{ start: 10, end: 13 }] },
  { text: "With the windows down", sung: 0, passes: [] },
  { text: "Sing it loud", sung: 1, passes: [{ start: 30, end: 32 }] },
  { text: "With the windows down!", sung: 1, passes: [{ start: 33, end: 36 }] },
];
const timed = (times: ([number, number] | null)[]): LyricLine[] =>
  heard.map((line, index) => ({ text: line.text, start: times[index]?.[0] ?? null, end: times[index]?.[1] ?? null }));

it("offers a skipped line the take sings elsewhere when both it and a sung copy have times", () => {
  expect(fixableLine(heard, timed([[10, 13], [14, 17], [30, 32], [33, 36]]), 1)).toBe(true);
});

// The engine lays the copy over the gap by the gap's time (line_seams.py › candidates): with none, the press had nothing
// to lay it over and crashed. A skipped line is never heard, so where the engine's timing failed or wasn't believed (every
// song of the 8 GB release gate, 2026-11-18), the hearing fills every line's time but this one.
it("doesn't offer a skipped line with no time, as when only the hearing timed the take", () => {
  expect(fixableLine(heard, timed([[10, 13], null, [30, 32], [33, 36]]), 1)).toBe(false);
  expect(fixableLine(heard, [], 1)).toBe(false);
});

it("doesn't offer a line whose only sung copy has no time", () => {
  expect(fixableLine(heard, timed([[10, 13], [14, 17], [30, 32], null]), 1)).toBe(false);
});

it("doesn't offer a line the take sings nowhere else", () => {
  expect(fixableLine(heard, timed([[10, 13], [14, 17], [30, 32], [33, 36]]), 0)).toBe(false);
});

it("pairs the times with the hearing by their words when the engine timed a different count of lines, as the engine does", () => {
  const lines: LyricLine[] = [
    { text: "On the open road", start: 10, end: 13 },
    { text: "With the windows down", start: 14, end: 17 },
    { text: "An extra line the engine timed", start: 18, end: 20 },
    { text: "Sing it loud", start: 30, end: 32 },
    { text: "With the windows down!", start: 33, end: 36 },
  ];
  expect(fixableLine(heard, lines, 1)).toBe(true);
  expect(fixableLine(heard, lines.map((line, index) => index === 1 ? { ...line, start: null, end: null } : line), 1)).toBe(false);
});
