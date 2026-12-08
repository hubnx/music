import { expect, it } from "vitest";
import type { Song } from "../src/shared/app-api.ts";
import { groupOf, groupTakes } from "../src/takes.ts";

function take(id: string, madeAt: string, songKey = id, kept = false): Song {
  return {
    id, title: id, idea: "", instrumental: false, lengthSeconds: 150, seed: 1, madeAt, secondsToMake: 9, lines: null, songKey, kept,
    lengthRaisedFrom: null, linesBeyondLength: 0, heard: null, mostlyUnheard: false, littleSinging: false, madeFrom: null, notFixedLines: [],
    text: { caption: "", lyrics: "", bpm: null, key: "C major", time_signature: "4", language: "en", length_seconds: 150 },
  };
}

it("groups each song's takes under it, the song with the newest take first", () => {
  const groups = groupTakes([take("Rain", "2026-11-04T10:00"), take("Road", "2026-11-04T11:00"), take("Rain 2", "2026-11-04T12:00", "Rain")]);
  expect(groups.map((group) => group.takes.map((song) => song.id))).toEqual([["Rain", "Rain 2"], ["Road"]]);
});

it("shows the take kept, or else the newest", () => {
  const takes = [take("Rain", "2026-11-04T10:00", "Rain", true), take("Rain 2", "2026-11-04T12:00", "Rain")];
  expect(groupTakes(takes)[0]!.shown.id).toBe("Rain");
  expect(groupTakes([take("Rain", "2026-11-04T10:00"), take("Rain 2", "2026-11-04T12:00", "Rain")])[0]!.shown.id).toBe("Rain 2");
});

it("takes stay together by their key, whatever their files are called", () => {
  const groups = groupTakes([take("Rain 2", "2026-11-04T12:00", "Rain"), take("Rain 3", "2026-11-04T13:00", "Rain")]);
  expect(groups).toHaveLength(1);
  expect(groupOf(groups, "Rain 3")?.takes.map((song) => song.id)).toEqual(["Rain 2", "Rain 3"]);
});
