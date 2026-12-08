import { expect, it } from "vitest";
import { linesTimedByHearing, redoneLineTimes } from "../electron/line-times.ts";

const original = [
  { text: "Rain on the window", start: 10, end: 13 },
  { text: "All night long", start: 14, end: 17 },
  { text: "Stay", start: 30, end: 32 },
  { text: "Stay with me", start: null, end: null },
];

it("keeps the original's times outside the redone stretch and takes the new ones inside it", () => {
  const redone = [
    { text: "Rain on the window", start: 2, end: 3 }, // outside: ignored, the original stands
    { text: "All night long", start: 2, end: 3 },
    { text: "Stay", start: 29.6, end: 31.8 },
    { text: "Stay with me", start: 32.4, end: 35 },
  ];
  expect(redoneLineTimes(original, redone, { start: 29, end: 36 })?.map((line) => line.start)).toEqual([10, 14, 29.6, 32.4]);
});

it("a line inside the stretch whose new time isn't believable shows untimed", () => {
  const redone = original.map((line) => ({ ...line, start: null, end: null }));
  expect(redoneLineTimes(original, redone, { start: 29, end: 36 })?.map((line) => line.start)).toEqual([10, 14, null, null]);
  expect(redoneLineTimes(original, null, { start: 29, end: 36 })?.map((line) => line.start)).toEqual([10, 14, null, null]);
});

it("a new time far outside the stretch is not believed", () => {
  const redone = original.map((line) => (line.text === "Stay" ? { ...line, start: 80, end: 82 } : line));
  expect(redoneLineTimes(original, redone, { start: 29, end: 36 })?.[2]?.start).toBeNull();
});

it("a take ACE-Step couldn't time takes each line's time from its first pass as heard; a line never heard stays untimed", () => {
  expect(linesTimedByHearing(null, [
    { text: "On the open road", sung: 1, passes: [{ start: 5, end: 6.9 }] },
    { text: "With the windows down", sung: 0, passes: [] },
    { text: "Sing it loud", sung: 2, passes: [{ start: 9, end: 10.4 }, { start: 30, end: 31.2 }] },
  ])).toEqual([
    { text: "On the open road", start: 5, end: 6.9 },
    { text: "With the windows down", start: null, end: null },
    { text: "Sing it loud", start: 9, end: 10.4 },
  ]);
});

it("no hearing, or none of it heard, gives no line times", () => {
  expect(linesTimedByHearing(null, null)).toBeNull();
  expect(linesTimedByHearing(null, [{ text: "On the open road", sung: 0, passes: [] }])).toBeNull();
});

// A take ACE-Step timed but for its bridge: the bridge's part showed dashed and couldn't be pressed (2026-11-12).
const partlyTimed = [
  { text: "On the open road", start: 5, end: 8 },
  { text: "Under a wide sky", start: null, end: null },
  { text: "Every mile a song", start: null, end: null },
  { text: "Sing it loud", start: 20, end: 23 },
];

it("a line ACE-Step left untimed takes the pass heard between the lines timed around it", () => {
  expect(linesTimedByHearing(partlyTimed, [
    { text: "On the open road", sung: 1, passes: [{ start: 4.6, end: 7.8 }] }, // timed already: kept as ACE-Step timed it
    { text: "Under a wide sky", sung: 2, passes: [{ start: 1, end: 2 }, { start: 9, end: 12 }] }, // the first runs back
    { text: "Every mile a song", sung: 1, passes: [{ start: 13, end: 20.5 }] }, // into the next line, within a second
    { text: "Sing it loud", sung: 1, passes: [{ start: 20, end: 23 }] },
  ])).toEqual([
    { text: "On the open road", start: 5, end: 8 },
    { text: "Under a wide sky", start: 9, end: 12 },
    { text: "Every mile a song", start: 13, end: 20.5 },
    { text: "Sing it loud", start: 20, end: 23 },
  ]);
});

it("a pass out of place, another line's words or another song's hearing leave the line untimed", () => {
  const heard = (passes: { start: number; end: number }[], text = "Under a wide sky") => [
    { text: "On the open road", sung: 1, passes: [{ start: 5, end: 8 }] },
    { text, sung: 1, passes },
    { text: "Every mile a song", sung: 0, passes: [] },
    { text: "Sing it loud", sung: 1, passes: [{ start: 20, end: 23 }] },
  ];
  expect(linesTimedByHearing(partlyTimed, heard([{ start: 24, end: 26 }]))).toBeNull(); // after the next timed line
  expect(linesTimedByHearing(partlyTimed, heard([{ start: 6, end: 9 }]))).toBeNull(); // over the line before it
  expect(linesTimedByHearing(partlyTimed, heard([{ start: 9, end: 12 }], "Under a grey sky"))).toBeNull();
  expect(linesTimedByHearing(partlyTimed, heard([{ start: 9, end: 12 }]).slice(1))).toBeNull();
});

// A line skipped where it's written and heard only in a later repeat once held back every line after it (review,
// 2026-11-12): the chorus's first line here, heard at 40 s, after the second verse.
it("a line heard only out of place stays untimed, and the lines after it are still timed in order", () => {
  const line = (text: string, ...starts: number[]) => ({ text, sung: starts.length, passes: starts.map((start) => ({ start, end: start + 3 })) });
  const timedByHearing = linesTimedByHearing(null, [
    line("Verse one", 5), line("Verse two", 9), line("Chorus one", 40), line("Chorus two", 17, 44),
    line("Wonder one", 25), line("Wonder two", 29), line("Out we go", 50),
  ]);
  expect(timedByHearing?.map((timed) => timed.start)).toEqual([5, 9, null, 17, 25, 29, 50]);
});

it("pairs a line with its hearing by its words, whatever spaces ACE-Step trimmed", () => {
  const own = [{ text: "On the open road", start: 5, end: 8 }, { text: "Under a wide sky", start: null, end: null }];
  const heard = [{ text: "On the open road", sung: 1, passes: [{ start: 5, end: 8 }] },
    { text: "Under a wide sky ", sung: 1, passes: [{ start: 9, end: 12 }] }];
  expect(linesTimedByHearing(own, heard)?.[1]).toEqual({ text: "Under a wide sky", start: 9, end: 12 });
});
