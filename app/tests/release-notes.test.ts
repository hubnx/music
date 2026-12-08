/**
 * What each version changes (src/shared/release-notes.ts), read by the window, the updates' feeds and the stores: a
 * wrong pick would show a person another version's notes, or none, with nothing to say so.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  compareVersions, FEED_VERSIONS, feedText, LONGEST_LINE, MOST_LINES, notesAfter, notesFromFeed, notesSince,
  RELEASE_NOTES, STORE_LIMITS, storeWhatsNew, whatsNewOnOpen, type ReleaseNote,
} from "../src/shared/release-notes.ts";
import { OPEN_SOURCE_VERSION } from "../src/shared/app-api.ts";

const appVersion: string = JSON.parse(readFileSync(path.join(import.meta.dirname, "..", "package.json"), "utf8")).version;
const notes: ReleaseNote[] = [
  { version: "0.1.33", lines: ["Third."] },
  { version: "0.1.32", lines: ["Second, a.", "Second, b."] },
  { version: "0.1.31", lines: ["First."] },
];
const versions = (picked: ReleaseNote[]) => picked.map((note) => note.version);

describe("the notes kept", () => {
  it("have every released version's lines, newest first, each version once", () => {
    expect(RELEASE_NOTES.map((note) => note.version)).toContain(appVersion); // the packaging refuses it otherwise
    expect(compareVersions(RELEASE_NOTES[0]!.version, appVersion)).toBeGreaterThanOrEqual(0); // the next one's, while it's made
    for (const [index, note] of RELEASE_NOTES.entries()) {
      if (index > 0) expect(compareVersions(RELEASE_NOTES[index - 1]!.version, note.version)).toBeGreaterThan(0);
    }
  });

  it("say each version in 1–4 short lines of one line each", () => {
    for (const note of RELEASE_NOTES) {
      expect(note.lines.length, note.version).toBeGreaterThanOrEqual(1);
      expect(note.lines.length, note.version).toBeLessThanOrEqual(MOST_LINES);
      for (const line of note.lines) {
        expect(line.length, line).toBeLessThanOrEqual(LONGEST_LINE);
        expect(line, line).toBe(line.trim());
        expect(line, line).not.toMatch(/\n|^[-#•]/); // the feed's and the stores' marks
      }
    }
  });
});

it("orders versions by their numbers, not as text", () => {
  expect(compareVersions("0.1.10", "0.1.9")).toBeGreaterThan(0);
  expect(compareVersions("0.2.0", "0.1.31")).toBeGreaterThan(0);
  expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
  expect(() => compareVersions("0.1", "0.1.0")).toThrow(/RELEASE_VERSION_UNREADABLE/);
});

it("shows a found update every version after the copy's, newest first", () => {
  expect(versions(notesAfter(notes, "0.1.31"))).toEqual(["0.1.33", "0.1.32"]);
  expect(notesAfter(notes, "0.1.33")).toEqual([]);
});

describe("the first open of a new version", () => {
  it("shows every version since the one the copy last opened", () => {
    expect(versions(notesSince(notes, "0.1.31", "0.1.33"))).toEqual(["0.1.33", "0.1.32"]);
  });

  it("shows only its own on a copy that kept no record, from before 0.1.32", () => {
    expect(versions(notesSince(notes, null, "0.1.32"))).toEqual(["0.1.32"]);
  });

  it("shows nothing on the version opened before, or on an older one after a newer", () => {
    expect(notesSince(notes, "0.1.33", "0.1.33")).toEqual([]);
    expect(notesSince(notes, "0.1.33", "0.1.32")).toEqual([]);
  });

  it("records the version opened, and only ever raises the record", () => {
    expect(whatsNewOnOpen(notes, "0.1.31", "0.1.33")).toEqual({ notes: notes.slice(0, 2), record: "0.1.33" });
    expect(whatsNewOnOpen(notes, undefined, "0.1.32")).toEqual({ notes: [notes[1]], record: "0.1.32" });
    expect(whatsNewOnOpen(notes, "0.1.33", "0.1.33")).toEqual({ notes: [], record: null }); // seen: never twice
    expect(whatsNewOnOpen(notes, "0.1.33", "0.1.32")).toEqual({ notes: [], record: null }); // an older copy on the same data
    expect(whatsNewOnOpen(notes, "not a version", "0.1.32")).toEqual({ notes: [notes[1]], record: "0.1.32" });
  });
});

describe("the feed's notes", () => {
  it("come back as written, the version's own and those before it", () => {
    const text = feedText(notes, "0.1.32");
    expect(text).toBe("## 0.1.32\n- Second, a.\n- Second, b.\n\n## 0.1.31\n- First.");
    expect(notesFromFeed(text)).toEqual(notes.slice(1));
  });

  it("reach back FEED_VERSIONS versions at most", () => {
    const many = Array.from({ length: FEED_VERSIONS + 5 }, (_, index) => ({ version: `0.2.${FEED_VERSIONS + 5 - index}`, lines: ["A line."] }));
    expect(notesFromFeed(feedText(many, many[0]!.version))).toHaveLength(FEED_VERSIONS);
  });

  it("refuse a version with no lines, so no release goes out without them", () => {
    expect(() => feedText(notes, "0.1.34")).toThrow(/RELEASE_NOTES_MISSING/);
  });

  it("give none for a feed without notes or of another shape", () => {
    expect(notesFromFeed(undefined)).toEqual([]);
    expect(notesFromFeed([{ version: "0.1.32", note: "GitHub's shape" }])).toEqual([]);
    expect(notesFromFeed("<p>Some HTML</p>")).toEqual([]);
    expect(notesFromFeed("## 0.1.32\n\n## 0.1.31\n- First.")).toEqual([{ version: "0.1.31", lines: ["First."] }]);
  });
});

describe("a store's What's new", () => {
  it("gathers every version after the store's, newest first, as bullets", () => {
    expect(storeWhatsNew(notes, "0.1.31", "0.1.33", STORE_LIMITS.microsoft)).toBe("• Third.\n• Second, a.\n• Second, b.");
    expect(storeWhatsNew(notes, null, "0.1.33", STORE_LIMITS.microsoft)).toBe("• Third.");
  });

  it("leaves out the oldest lines past the store's limit", () => {
    expect(storeWhatsNew(notes, "0.1.31", "0.1.33", "• Third.\n• Second, a.".length)).toBe("• Third.\n• Second, a.");
  });

  it("refuses a version with nothing new to say", () => {
    expect(() => storeWhatsNew(notes, "0.1.33", "0.1.33", STORE_LIMITS.apple)).toThrow(/RELEASE_NOTES_MISSING/);
  });
});

it("never writes a version past the open-source one while that one has no lines, as its once-only note would never show", () => {
  const later = RELEASE_NOTES.filter((note) => compareVersions(note.version, OPEN_SOURCE_VERSION) > 0);
  if (later.length) expect(RELEASE_NOTES.map((note) => note.version)).toContain(OPEN_SOURCE_VERSION);
});
