/**
 * The best take first's rules (src/best-take.ts): a wrong rank would offer a take that sang less, or hide one that
 * sang more, and a wrong power rule would drain a laptop's battery; none of it would show as an error.
 */
import { describe, expect, it } from "vitest";
import { extrasAllowed, GUARD_RETRIES, offerFor, sungOf, voiceless, worthOffering } from "../src/best-take.ts";
import type { Song } from "../src/shared/app-api.ts";

const LYRICS = "[Verse]\nOn the open road\nWith the windows down\n[Chorus]\nHappy birthday, dear Maya\nSing it loud\n[Chorus]\nHappy birthday, dear Maya\nSing it loud\n[Outro]\nOoh, ooh";
const LINES = ["On the open road", "With the windows down", "Happy birthday, dear Maya", "Sing it loud", "Happy birthday, dear Maya", "Sing it loud", "Ooh, ooh"];

/** A take whose lines were sung as `sung` says, one count per sung line in order. */
function take(id: string, sung: number[] | null, secondsToMake = 50): Song {
  return {
    id, title: "Maya", idea: "", instrumental: false, lengthSeconds: 150, seed: 1, madeAt: "2026-11-14T10:00", secondsToMake, lines: null,
    songKey: "maya", kept: false, lengthRaisedFrom: null, linesBeyondLength: 0, madeFrom: null, notFixedLines: [],
    heard: sung ? LINES.map((text, index) => ({ text, sung: sung[index]!, passes: [] })) : null, mostlyUnheard: false, littleSinging: false,
    text: { caption: "", lyrics: LYRICS, bpm: 120, key: "C major", time_signature: "4", language: "en", length_seconds: 150 },
  };
}

describe("what a take sang", () => {
  it("counts the choruses whose first line was sung, then every line with words, never vocables", () => {
    expect(sungOf(take("a", [1, 1, 0, 1, 1, 1, 0]))).toEqual({ chorusStarts: 1, lines: 5 });
    expect(sungOf(take("a", [1, 1, 1, 1, 1, 1, 1]))).toEqual({ chorusStarts: 2, lines: 6 }); // "Ooh, ooh" isn't a line of words
  });

  it("uses the hearing's flags for lines with words and still counts every sung chorus opening", () => {
    const song = take("a", [1, 1, 1, 1, 1, 1, 1]);
    song.heard![2]!.checkable = false; // Happy birthday, dear Maya
    expect(sungOf(song)).toEqual({ chorusStarts: 2, lines: 5 });
    song.heard![6]!.checkable = true; // Ooh, ooh
    expect(sungOf(song)).toEqual({ chorusStarts: 2, lines: 6 });
  });

  it("knows nothing until the take is heard", () => {
    expect(sungOf(take("a", null))).toBeNull();
  });
});

describe("the offer", () => {
  it("names the take that sang more, and by how much", () => {
    const mine = take("a", [1, 0, 0, 1, 1, 1, 0]);
    const offer = offerFor(mine, [mine, take("b", [1, 1, 1, 1, 1, 1, 0])]);
    expect(offer).toMatchObject({ take: { id: "b" }, moreLines: 2, moreChorusStarts: 1 });
  });

  it("ranks the name in more choruses above a line more elsewhere", () => {
    const mine = take("a", [1, 1, 0, 1, 1, 1, 0]); // one name, 5 lines
    const moreLines = take("b", [1, 1, 0, 1, 1, 1, 0]); // the same
    const moreNames = take("c", [0, 0, 1, 1, 1, 1, 0]); // both names, 4 lines
    expect(offerFor(mine, [moreLines, moreNames])?.take.id).toBe("c");
  });

  it("is said only for a real gain: two lines, or a chorus opening; one line is the recognizer's own noise", () => {
    const mine = take("a", [1, 1, 0, 1, 1, 0, 0]); // the name in one chorus, 4 lines
    expect(worthOffering(offerFor(mine, [take("b", [1, 1, 0, 1, 1, 1, 0])])!)).toBe(false); // one line more
    expect(worthOffering(offerFor(mine, [take("b", [1, 1, 1, 1, 1, 1, 0])])!)).toBe(true); // the name in a chorus more
    expect(worthOffering(offerFor(take("a", [0, 0, 1, 1, 1, 1, 0]), [take("b", [1, 1, 1, 1, 1, 1, 0])])!)).toBe(true); // two lines more
  });

  it("offers nothing when no other take sang more, or none is heard yet", () => {
    const mine = take("a", [1, 1, 1, 1, 1, 1, 0]);
    expect(offerFor(mine, [take("b", [1, 1, 1, 1, 1, 0, 0])])).toBeNull();
    expect(offerFor(mine, [take("b", null)])).toBeNull();
    expect(offerFor(take("a", null), [mine])).toBeNull();
  });
});

describe("how many extra takes", () => {
  const plugged = { onBattery: false, level: null };
  it("makes one on a Mac's pace and two where a take is quick", () => {
    expect(extrasAllowed(take("a", [1, 1, 1, 1, 1, 1, 0], 55), plugged)).toBe(1);
    expect(extrasAllowed(take("a", [1, 1, 1, 1, 1, 1, 0], 19), plugged)).toBe(2);
  });

  it("makes none for an instrumental: there are no words to count", () => {
    expect(extrasAllowed({ ...take("a", null, 19), instrumental: true }, plugged)).toBe(0);
  });

  it("makes one on battery, and none under 30%", () => {
    expect(extrasAllowed(take("a", [1, 1, 1, 1, 1, 1, 0], 19), { onBattery: true, level: 0.8 })).toBe(1);
    expect(extrasAllowed(take("a", [1, 1, 1, 1, 1, 1, 0], 19), { onBattery: true, level: 0.2 })).toBe(0);
  });

  it("makes a take with little singing again, whatever the power, a bounded number of times", () => {
    const silent: Song = { ...take("a", null), mostlyUnheard: true, littleSinging: true }; // as the engine files one (hearing.py › Heard)
    expect(voiceless(silent)).toBe(true);
    expect(extrasAllowed(silent, { onBattery: true, level: 0.1 })).toBe(GUARD_RETRIES);
    expect(voiceless(take("a", null))).toBe(false); // not heard yet, or a hearing that broke: not the take's fault
    // Mostly unheard, its words heard: another language, or a voice under the music, which a retry won't fix.
    expect(voiceless({ ...take("a", null), mostlyUnheard: true })).toBe(false);
  });

  it("offers a take that sang over one mostly unheard as clearer singing, its lines not counted", () => {
    const unheard: Song = { ...take("a", null), mostlyUnheard: true };
    const offer = offerFor(unheard, [take("b", [1, 1, 1, 1, 1, 1, 0])])!;
    expect(offer).toMatchObject({ take: { id: "b" }, clearer: true });
    expect(worthOffering(offer)).toBe(true);
    expect(offerFor(unheard, [{ ...take("c", null), mostlyUnheard: true }])).toBeNull(); // two mostly unheard: nothing to offer
  });
});
