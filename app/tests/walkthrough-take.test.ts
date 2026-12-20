import { expect, it } from "vitest";
import { songUrl, type Song, type SongProgress } from "../src/shared/app-api.ts";
import { hearingReady, requestedTake, type Press } from "../scripts/walkthrough-take.ts";

const first: Song = {
  id: "Rain #1", title: "Rain", songKey: "a", madeAt: "2026-12-20T10:00", madeFrom: null, instrumental: false,
  idea: "", lengthSeconds: 150, seed: 1, secondsToMake: 4, lines: null, kept: false, notFixedLines: [],
  lengthRaisedFrom: null, linesBeyondLength: 0, heard: null, mostlyUnheard: false, littleSinging: false,
  text: { caption: "", lyrics: "Rain", bpm: null, key: "C major", time_signature: "4", language: "en", length_seconds: 150 },
};
const extra = { ...first, id: "Rain #2", madeAt: "2026-12-20T10:01" };
const other = { ...first, id: "Rain #3", songKey: "b", madeAt: "2026-12-20T10:02" };
const later = { ...extra, id: "Rain #4", madeAt: "2026-12-20T10:03" };
const done = (songId: string, song: Song): SongProgress => ({ state: "done", songId, song });
const writing: SongProgress = { state: "writing", songId: "making-new" };

it("requires the new request's filed ID, encoded player URL and fresh key even with identical titles", () => {
  const press: Press = { source: first, offset: 1, action: { kind: "new", instrumental: false } };
  const events = [done("making-first", first), writing, done("making-extra", extra)];
  const selected = (src: string, songs = [later, other, extra, first]) => requestedTake(press, events, src, songs);
  const url = "song://library/Rain%20%233";
  expect(selected(url)).toBeUndefined();
  const newExtra = { ...later, songKey: other.songKey };
  expect(requestedTake(press, [...events, done("background", newExtra)], songUrl(newExtra.id), [newExtra])).toBeUndefined();
  events.push(done("making-new", other), done("making-later", later));
  expect(selected(songUrl(extra.id))).toBeUndefined();
  expect(selected("song://library/Rain #3")).toBeUndefined();
  expect(selected(url, [extra])).toBeUndefined();
  expect(selected(url, [{ ...other, songKey: first.songKey }])).toBeUndefined();
  expect(selected(url)).toEqual({ requestId: "making-new", song: other });
  const reused = [done("making-first", first), writing, done("making-new", extra)];
  expect(requestedTake(press, reused, songUrl(extra.id), [extra])).toBeUndefined();
});

it("accepts a claimed whole sibling finished before or after the press, even with a newer extra", () => {
  const events = [done("making-first", first), done("making-extra", extra), done("making-other", other), done("making-later", later)];
  const press: Press = { source: first, offset: events.length, action: { kind: "another" } };
  const selected = (song: Song) => requestedTake(press, events, songUrl(song.id), [later, other, extra, first]);
  expect(selected(first)).toBeUndefined();
  expect(selected(other)).toBeUndefined();
  expect(selected(extra)?.requestId).toBe("making-extra");
  expect(requestedTake({ ...press, offset: 1 }, events, songUrl(extra.id), [extra])?.song).toBe(extra);
});

it("checks the operation, source, song key and options even when a whole take finishes too", () => {
  const redo = { kind: "redo", part: "Chorus", mode: "keep_beat" } as const;
  const restyle = { kind: "restyle", style: "folk", strength: "close" } as const;
  function selected(action: Press["action"], madeFrom: Song["madeFrom"], songKey = first.songKey) {
    const song = { ...later, madeFrom, songKey };
    return requestedTake({ source: first, offset: 0, action }, [done("extra", extra), done("edit", song)], songUrl(song.id), [song, extra]);
  }
  const redone = { ...redo, takeMadeAt: first.madeAt };
  const restyled = { ...restyle, takeMadeAt: first.madeAt };
  expect(selected(redo, null)).toBeUndefined();
  expect(selected({ kind: "another" }, redone)).toBeUndefined();
  expect(selected(redo, restyled)).toBeUndefined();
  expect(selected(redo, { ...redone, takeMadeAt: extra.madeAt })).toBeUndefined();
  expect(selected(redo, { ...redone, mode: "new_idea" })).toBeUndefined();
  expect(selected(redo, { ...redone, part: "Verse" })).toBeUndefined();
  expect(selected(restyle, restyled, other.songKey)).toBeUndefined();
  expect(selected(restyle, { ...restyled, strength: "free" })).toBeUndefined();
  expect(selected(restyle, { ...restyled, style: "rock" })).toBeUndefined();
  const stale = { ...later, madeFrom: redone };
  expect(requestedTake({ source: first, action: redo, offset: 1 }, [done("old", stale)], songUrl(stale.id), [stale])).toBeUndefined();
  expect(selected(redo, redone)?.requestId).toBe("edit");
  expect(selected(restyle, restyled)?.requestId).toBe("edit");
});

it("requires the claimed take's own successful hearing, including one already recorded", () => {
  const take = { requestId: "making-extra", song: extra };
  const heard = { ...extra, heard: [{ text: "Rain", sung: 0, passes: [] }] };
  const events: SongProgress[] = [
    done(take.requestId, extra),
    { state: "heard", songId: "wrong", song: heard },
    { state: "heard", songId: take.requestId, song: { ...heard, id: later.id } },
    { state: "heard", songId: take.requestId, song: extra },
  ];
  expect(hearingReady(take, events)).toBe(false);
  events.push({ state: "heard", songId: take.requestId, song: heard }, done("later", later));
  expect(hearingReady(take, events)).toBe(true);
});

it("an instrumental needs its own completion but no hearing", () => {
  const song = { ...other, instrumental: true };
  const press: Press = { source: first, offset: 0, action: { kind: "new", instrumental: true } };
  const failed: SongProgress = { state: "failed", songId: writing.songId, error: "song_filing_failed" };
  expect(requestedTake(press, [writing, failed, done("extra", extra)], songUrl(song.id), [song])).toBeUndefined();
  const take = requestedTake(press, [writing, done(writing.songId, song)], songUrl(song.id), [song]);
  expect(hearingReady(take!, [])).toBe(true);
});
