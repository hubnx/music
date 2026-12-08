/**
 * The lyric video's rules (src/lyric-video.ts): a line lit at the wrong moment, or a skipped line lit as if sung, would
 * show only in a video someone already sent.
 */
import { describe, expect, it } from "vitest";
import { wrapText } from "../src/drawn-text.ts";
import { cuesOf, timeLyrics } from "../src/lyric-lines.ts";
import { momentAt, rightToLeft } from "../src/lyric-video.ts";

const cues = [
  { text: "On the open road", start: 10, end: 13 },
  { text: "With the windows down", start: 13.5, end: 16 },
  { text: "Sing it loud", start: 30, end: 32 },
];

describe("what a frame shows", () => {
  it("lights the line being sung, with the next under it", () => {
    expect(momentAt(cues, 11, 60)).toEqual({ line: "On the open road", next: "With the windows down", lit: true, progress: 11 / 60 });
  });

  it("shows the coming line unlit just before it's sung, and nothing in a long break", () => {
    expect(momentAt(cues, 29, 60)).toMatchObject({ line: "Sing it loud", lit: false });
    expect(momentAt(cues, 22, 60)).toMatchObject({ line: null, next: null, lit: false });
    expect(momentAt(cues, 0, 60)).toMatchObject({ line: null });
  });

  it("knows how far through the song it is, held within the song", () => {
    expect(momentAt(cues, 90, 60).progress).toBe(1);
    expect(momentAt([], 5, 0).progress).toBe(0);
  });
});

describe("the lines a video shows", () => {
  it("never lights a line the hearing marked Not sung: the video's lines are the ones heard, as sung", () => {
    const lyrics = "[Verse]\nOn the open road\nWith the windows down\n[Chorus]\nSing it loud";
    const timed = [{ text: "On the open road", start: 10, end: 13 }, { text: "With the windows down", start: 13.5, end: 16 }, { text: "Sing it loud", start: 30, end: 32 }];
    const heard = [
      { text: "On the open road", sung: 1, passes: [{ start: 10, end: 13 }] },
      { text: "With the windows down", sung: 0, passes: [] }, // skipped by the singer
      { text: "Sing it loud", sung: 2, passes: [{ start: 30, end: 32 }, { start: 50, end: 52 }] },
    ];
    const cues = cuesOf(timeLyrics(lyrics, timed, heard));
    expect(cues.map((cue) => cue.text)).toEqual(["On the open road", "Sing it loud", "Sing it loud"]);
    // Where the skipped line would be sung: the line before held through the short gap, as the player does, then nothing.
    expect(momentAt(cues, 14, 60).line).toBe("On the open road");
    expect(momentAt(cues, 15.5, 60)).toMatchObject({ line: null });
  });
});

describe("drawing a line", () => {
  it("tells right-to-left scripts", () => {
    expect(rightToLeft("أغنية جميلة")).toBe(true);
    expect(rightToLeft("שיר יפה")).toBe(true);
    expect(rightToLeft("A song")).toBe(false);
  });

  it("wraps by words, between letters where a word or a script without spaces is wider, and caps with an ellipsis", () => {
    const fits = (row: string) => row.length <= 12;
    expect(wrapText("With the windows down tonight", fits)).toEqual(["With the", "windows down", "tonight"]);
    expect(wrapText("子供の頃に見た夢をまだ覚えている", (row) => row.length <= 8)).toEqual(["子供の頃に見た夢", "をまだ覚えている"]);
    expect(wrapText("With the windows down tonight", fits, 2)).toEqual(["With the", "windows…"]);
  });
});
