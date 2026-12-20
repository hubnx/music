import { expect, it } from "vitest";
import { heardSkipped, LIT_LATER_SECONDS, lineAt, songParts, timeLyrics, vocablesOnly, whenSung } from "../src/lyric-lines.ts";
import cases from "./fixtures/vocables.json" with { type: "json" };

const lyrics = "[Verse]\nRain on the window,\nAll night long\n\n[Chorus]\nStay";
const timed = [
  { text: "Rain on the window", start: 10, end: 13 },
  { text: "all night long!", start: 14, end: 17 },
  { text: "Stay", start: 30, end: 32 },
];

it("matches each sung line to its timing by its words, whatever the punctuation and case", () => {
  const rows = timeLyrics(lyrics, timed);
  // The blank line before [Chorus] isn't drawn: the space before a label is the window's own.
  expect(rows.map((row) => [row.text, row.part, row.time?.start ?? null])).toEqual([
    ["Verse", true, null], ["Rain on the window,", false, 10], ["All night long", false, 14],
    ["Chorus", true, null], ["Stay", false, 30],
  ]);
});

it("a line the timing missed doesn't throw off the lines after it", () => {
  const rows = timeLyrics(lyrics, [timed[0]!, timed[2]!]);
  expect(rows.filter((row) => !row.part && row.text).map((row) => row.time?.start ?? null)).toEqual([10, null, 30]);
});

it("a line the engine couldn't time believably shows untimed, and the next still pairs up", () => {
  const rows = timeLyrics(lyrics, [timed[0]!, { text: "All night long", start: null, end: null }, timed[2]!]);
  expect(rows.filter((row) => !row.part && row.text).map((row) => row.time?.start ?? null)).toEqual([10, null, 30]);
});

it("a repeated chorus line takes its own time, not the first one's", () => {
  const chorus = "Stay\nStay\nStay";
  const times = [{ text: "Stay", start: 30, end: 32 }, { text: "Stay", start: 33, end: 35 }, { text: "Stay", start: 36, end: 38 }];
  expect(timeLyrics(chorus, times).map((row) => row.time?.start)).toEqual([30, 33, 36]);
});

it("without timings the lyrics read as before", () => {
  expect(timeLyrics(lyrics, null).every((row) => row.time === null)).toBe(true);
});

it("once heard, the lit line follows the singing: a part sung again lights again, a line never sung never lights", () => {
  const heard = [
    { text: "Rain on the window,", sung: 1, passes: [{ start: 10.4, end: 12.8 }] },
    { text: "All night long", sung: 0, passes: [] },
    { text: "Stay", sung: 2, passes: [{ start: 30.2, end: 31.5 }, { start: 60, end: 61.4 }] },
  ];
  const rows = timeLyrics(lyrics, timed, heard);
  expect(rows.map((row) => row.heard?.sung ?? null)).toEqual([null, 1, 0, null, 2]);
  expect(whenSung(rows).map(({ row, time }) => [rows[row]!.text, time.start])).toEqual([
    ["Rain on the window,", 10.4 + LIT_LATER_SECONDS], ["Stay", 30.2 + LIT_LATER_SECONDS], ["Stay", 60 + LIT_LATER_SECONDS],
  ]);
});

it("until it's heard, or heard before its passes were kept, the lines light from their line times, in order", () => {
  const later = (seconds: number[]) => seconds.map((value) => value + LIT_LATER_SECONDS);
  expect(whenSung(timeLyrics(lyrics, timed)).map(({ time }) => time.start)).toEqual(later([10, 14, 30]));
  const keptNoPasses = [{ text: "Rain on the window,", sung: 1, passes: [] }, { text: "All night long", sung: 1, passes: [] }, { text: "Stay", sung: 2, passes: [] }];
  expect(whenSung(timeLyrics(lyrics, timed, keptNoPasses)).map(({ time }) => time.start)).toEqual(later([10, 14, 30]));
});

// Both timings lit lines a median 0.45 s early against people's labels (JamendoLyrics, 2026-11-18); a Redo's stretch is
// measured on the times as placed, so only what lights moves.
it("lines light LIT_LATER_SECONDS after either timing places them, and a part's stretch for a Redo doesn't move", () => {
  const rows = timeLyrics(lyrics, timed);
  expect(whenSung(rows)[0]!.time).toEqual({ start: 10 + LIT_LATER_SECONDS, end: timed[0]!.end! + LIT_LATER_SECONDS });
  expect(rows.find((row) => row.time)!.time!.start).toBe(10);
});

it("a hearing whose line doesn't match the row marks nothing on it", () => {
  const rows = timeLyrics(lyrics, timed, [{ text: "Something else", sung: 0, passes: [] }, { text: "All night long", sung: 1, passes: [] }]);
  expect(rows.map((row) => row.heard?.sung ?? null)).toEqual([null, null, 1, null, null]);
});

it("lights the line being sung, and none before the first or in a long pause", () => {
  expect(lineAt(timed, 5)).toBe(-1);
  expect(lineAt(timed, 11)).toBe(0);
  expect(lineAt(timed, 13.5)).toBe(0); // between two close lines, the last one sung stays lit
  expect(lineAt(timed, 15)).toBe(1);
  expect(lineAt(timed, 25)).toBe(-1); // an instrumental break
  expect(lineAt(timed, 31)).toBe(2);
});


it("each named part with timed lines can be made again, a little past its lines", () => {
  expect(songParts(timeLyrics(lyrics, timed), 150)).toEqual([
    { label: "Verse", name: "Verse", stretch: { start: 9.5, end: 18 }, sung: true },
    { label: "Chorus", name: "Chorus", stretch: { start: 29.5, end: 33 }, sung: true },
  ]);
});

it("a part none of whose lines were timed can't be made again", () => {
  expect(songParts(timeLyrics(lyrics, [timed[0]!, timed[1]!]), 150).map((part) => part.stretch !== null)).toEqual([true, false]);
});


it("an untimed line at a part's edge is redone too: the part runs out to its neighbors' lines", () => {
  const parts = songParts(timeLyrics(lyrics, [{ text: "Rain on the window", start: null, end: null }, timed[1]!, timed[2]!]), 150);
  expect(parts[0]!.stretch).toEqual({ start: 0, end: 18 });
});

it("a part's margin stops halfway to the next part's first line", () => {
  const close = [timed[0]!, timed[1]!, { text: "Stay", start: 17.6, end: 19 }];
  const [verse, chorus] = songParts(timeLyrics(lyrics, close), 150);
  expect(verse!.stretch!.end).toBe(17.3);
  expect(chorus!.stretch!.start).toBe(17.3);
});

it("a part too short for the engine is widened to two seconds, inside the song", () => {
  const short = songParts(timeLyrics("[Intro]\nHey", [{ text: "Hey", start: 0, end: 0.9 }]), 150)[0]!;
  expect(short.stretch).toEqual({ start: 0, end: 2 });
});

it("a part is named without the performance note the text model adds, and numbered by that name", () => {
  const rows = timeLyrics("[Verse 1: Male Rap]\nA\n[Chorus: Female Vocal]\nB\n[Intro - Guitar & Drums]\nC\n[Chorus]\nD",
    [{ text: "A", start: 10, end: 12 }, { text: "B", start: 20, end: 22 }, { text: "C", start: 30, end: 32 }, { text: "D", start: 40, end: 42 }]);
  expect(songParts(rows, 150).map((part) => [part.label, part.name])).toEqual([
    ["Verse 1: Male Rap", "Verse 1"], ["Chorus: Female Vocal", "Chorus 1"], ["Intro - Guitar & Drums", "Intro"], ["Chorus", "Chorus 2"],
  ]);
});

it("a part that repeats is numbered, so each Redo says which", () => {
  const parts = songParts(timeLyrics("[Chorus]\nStay\n[Chorus]\nStay", [{ text: "Stay", start: 10, end: 12 }, { text: "Stay", start: 30, end: 32 }]), 150);
  expect(parts.map((part) => part.name)).toEqual(["Chorus 1", "Chorus 2"]);
});

it("a part with lines to sing is marked so, an instrumental break or a stage direction is not", () => {
  const rows = timeLyrics("[Intro]\n[Verse]\nA\n[Instrumental Break]\n[Chorus]\nB\n[Final chord fades out]", [{ text: "A", start: 10, end: 12 }, { text: "B", start: null, end: null }]);
  expect(songParts(rows, 150).map((part) => [part.name, part.sung, part.stretch !== null])).toEqual([
    ["Intro", false, false], ["Verse", true, true], ["Instrumental Break", false, false], ["Chorus", true, false], ["Final chord fades out", false, false],
  ]);
});


it("every part reads alike: a description in its label or on the line after it becomes its note", () => {
  const described = "[Intro - Synth Arpeggio]\n\n[Verse 1: Male Vocal]\nRain on the window\n\n[Bridge]\n[Synth melody and drum beat]\n\n[Chorus]\nStay";
  expect(timeLyrics(described, null).map((row) => [row.text, row.part, row.note])).toEqual([
    ["Intro - Synth Arpeggio", true, "synth arpeggio"], ["Verse 1: Male Vocal", true, "male vocal"], ["Rain on the window", false, null],
    ["Bridge", true, "synth melody and drum beat"], ["Chorus", true, null], ["Stay", false, null],
  ]);
});

it("a line naming a part is a part of its own, and blank lines between verses with no labels stay", () => {
  expect(timeLyrics("[Intro]\n[Guitar Solo]\n[Verse]\nOne\n\nTwo", null).map((row) => [row.text, row.part])).toEqual([
    ["Intro", true], ["Guitar Solo", true], ["Verse", true], ["One", false], ["", false], ["Two", false],
  ]);
});

// The demo video's films marked each "Ee-ya ee-ya" line Not sung, 12 of 12 (2026-11-12): the recognizer rarely
// writes vocables down, so a line of them alone can't be checked.
// The cases live in one file the engine's test reads too (its no-singing and loop rules use the same definition).
it("a line of vocables alone, its letters drawn out or not, is never marked as skipped", () => {
  for (const line of cases.vocables) {
    expect([line, vocablesOnly(line)]).toEqual([line, true]);
  }
  // A word in another script, an accented one, a number: a line with words, checked like any (review, 2026-11-12).
  for (const line of cases.words) {
    expect([line, vocablesOnly(line)]).toEqual([line, false]);
  }
  expect(heardSkipped({ text: "Ee-ya ee-ya", sung: 0, passes: [] })).toBe(false);
  expect(heardSkipped({ text: "Rain on the window", sung: 0, passes: [] })).toBe(true);
  expect(heardSkipped({ text: "Rain on the window", sung: 1, passes: [{ start: 3, end: 5 }] })).toBe(false);
});

it("uses the hearing's flag even when the line reads differently", () => {
  expect(heardSkipped({ text: "Ee-ya ee-ya", sung: 0, passes: [], checkable: true })).toBe(true);
  expect(heardSkipped({ text: "Rain on the window", sung: 0, passes: [], checkable: false })).toBe(false);
});
