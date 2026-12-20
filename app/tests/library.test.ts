import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fileNameFor, Library, titleFor, type FinishedSong } from "../electron/library.ts";
import type { Song, SongRequest } from "../src/shared/app-api.ts";
import type { SongText } from "../src/shared/engine-protocol.ts";

const request: SongRequest = { idea: "a song about rain", lyrics: null, instrumental: false, lengthSeconds: null, seed: null, songKey: null, text: null, nameLine: null };
const text: SongText = {
  caption: "pop", lyrics: "[Verse]\nRain on the window\nAll night long", bpm: 100, key: "C major",
  time_signature: "4", language: "en", length_seconds: 150,
};
const lines = [{ text: "Rain on the window", start: 10, end: 13 }];
const finished: FinishedSong = { request, text, lengthSeconds: 150, lengthRaisedFrom: null, linesBeyondLength: 0, seed: 7, seconds: { writing: 1, music: 2, decoding: 1, total: 3 }, lines, fallbackTitle: null, madeFrom: null };

let folder: string;
let trashed: string[];
let library: Library;

beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "music-library-"));
  trashed = [];
  library = new Library(folder, async (file) => {
    trashed.push(path.basename(file));
    await rm(file);
  });
});
afterEach(() => rm(folder, { recursive: true, force: true }));

async function make(songKey: string | null = null): Promise<string> {
  const { songId, file } = await library.start();
  await writeFile(file, "fLaC");
  await new Promise((resolve) => setTimeout(resolve, 5)); // takes are ordered by when they were made
  return (await library.finish(songId, { ...finished, request: { ...request, songKey } })).id;
}

async function keyOf(songId: string): Promise<string> {
  return (await library.list()).find((song) => song.id === songId)!.songKey;
}

const shape = (songs: Song[]) => songs.map((song) => [song.id, song.title, song.kept]);

it("a take redone before 0.1.25 reads as made from a redo", async () => {
  const songId = await make();
  const file = path.join(folder, `${songId}.json`);
  const { madeFrom: _, ...older } = JSON.parse(await readFile(file, "utf8")) as Song;
  await writeFile(file, JSON.stringify({ ...older, redoneFrom: { takeMadeAt: "2026-11-10T10:00:00.000Z", part: "Chorus", mode: "keep_beat" } }));
  const read = (await library.list()).find((song) => song.id === songId)!;
  expect(read.madeFrom).toEqual({ kind: "redo", takeMadeAt: "2026-11-10T10:00:00.000Z", part: "Chorus", mode: "keep_beat" });
  expect("redoneFrom" in read).toBe(false);
});

describe("titles", () => {
  it("is the first sung line, then the idea", () => {
    expect(titleFor(request, text)).toBe("Rain on the window");
    // Taken from the idea, it starts with a capital, as a sung line's title does.
    expect(titleFor(request, { ...text, lyrics: "[Verse]\n[Chorus]" })).toBe("A song about rain");
    expect(titleFor({ ...request, instrumental: true }, text)).toBe("A song about rain");
    expect(titleFor({ ...request, idea: "" }, { ...text, lyrics: "" })).toBe("Untitled song");
  });

  it("leaves out sung ad-libs in brackets", () => {
    expect(titleFor(request, { ...text, lyrics: "[Verse]\n(Ooh-ooh-ooh-ooh)\nRain on the window" })).toBe("Rain on the window");
    expect(titleFor(request, { ...text, lyrics: "[Verse]\n(Hey) Rain on the window (ooh)" })).toBe("Rain on the window");
  });

  it("shortens long titles", () => {
    expect(titleFor(request, { ...text, lyrics: "x".repeat(80) })).toHaveLength(60);
  });

  it("shortens by whole characters, never splitting an emoji in two", () => {
    const title = titleFor(request, { ...text, lyrics: `${"a".repeat(58)}\u{1F3B5}\u{1F3B5} and more` });
    expect([...title]).toHaveLength(60);
    expect(title).toBe(`${"a".repeat(58)}\u{1F3B5}…`);
  });

  it("makes file names Windows and macOS accept", () => {
    expect(fileNameFor('What? "Yes": a/b\\c *now*')).toBe("What Yes abc now");
    expect(fileNameFor("...")).toBe("Song");
    // Half an emoji, as a title cut before 0.1.40 can end with, no file name or download carries.
    expect(fileNameFor("Night drive \ud83c")).toBe("Night drive");
  });
});

describe("the songs folder", () => {
  it("keeps a finished song as a FLAC and its record, named by its title", async () => {
    const id = await make();
    expect(id).toBe("Rain on the window");
    expect((await readdir(folder)).sort()).toEqual(["Rain on the window.flac", "Rain on the window.json"]);
    const [song] = await library.list();
    expect(song).toMatchObject({ id, title: "Rain on the window", seed: 7, lengthSeconds: 150, secondsToMake: 3, lines });
  });

  it("keeps Fix this line's one answer with the take, once a line, and reads none for a take from before it", async () => {
    const id = await make();
    const [take] = await library.list();
    await library.markNotFixed(take!, 3);
    await library.markNotFixed(take!, 1);
    await library.markNotFixed(take!, 3);
    expect((await library.song(id)).notFixedLines).toEqual([1, 3]);
    const record = JSON.parse(await readFile(path.join(folder, `${id}.json`), "utf8"));
    delete record.notFixedLines;
    await writeFile(path.join(folder, `${id}.json`), JSON.stringify(record));
    expect((await library.list())[0]?.notFixedLines).toEqual([]); // as the window reads takes
  });

  it("keeps both checkable flags and passes when a hearing is saved and reloaded", async () => {
    const id = await make();
    const heard = [
      { text: "Rain on the window", sung: 1, checkable: true, passes: [{ start: 10, end: 13 }] },
      { text: "All night long", sung: 0, checkable: false, passes: [] },
    ];
    await library.setHeard(await library.song(id), { heard, mostlyUnheard: false, littleSinging: false });
    expect((await library.song(id)).heard).toStrictEqual(heard);
    expect((await library.list())[0]?.heard).toStrictEqual(heard);
  });

  it("reads a hearing saved without passes or flags and leaves the original record alone", async () => {
    const id = await make();
    const file = path.join(folder, `${id}.json`);
    const heard = [{ text: "Rain on the window", sung: 1 }, { text: "All night long", sung: 0 }];
    await writeFile(file, JSON.stringify({ ...await library.song(id), heard }));
    expect((await library.list())[0]?.heard).toStrictEqual(heard.map((line) => ({ ...line, passes: [] })));
    expect((await library.song(id)).heard).toStrictEqual(heard);
  });

  it("a song made before lines were timed lists with none", async () => {
    const id = await make();
    const record = JSON.parse(await readFile(path.join(folder, `${id}.json`), "utf8"));
    delete record.lines;
    await writeFile(path.join(folder, `${id}.json`), JSON.stringify(record));
    expect((await library.list())[0]?.lines).toBeNull();
  });

  it("numbers a second song with the same title", async () => {
    await make();
    expect(await make()).toBe("Rain on the window 2");
  });

  it("lists the newest first and skips a record it can't read", async () => {
    await make();
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await make();
    await writeFile(path.join(folder, "broken.json"), "{");
    expect((await library.list()).map((song) => song.id)).toEqual([second, "Rain on the window"]);
  });

  it("renames the files with the title", async () => {
    const id = await make();
    const renamed = await library.rename(id, "Storm");
    expect(renamed).toMatchObject({ id: "Storm", title: "Storm" });
    expect((await readdir(folder)).sort()).toEqual(["Storm.flac", "Storm.json"]);
  });

  it("moves both files to the Trash", async () => {
    const id = await make();
    await library.moveToTrash(id);
    expect(trashed.sort()).toEqual([`${id}.flac`, `${id}.json`]);
    expect(await library.list()).toEqual([]);
  });

  it("another take joins its song by its key, under the title the song has now", async () => {
    const first = await make();
    const key = await keyOf(first);
    await library.rename(first, "Our road"); // as when the person renames it while the take is made
    const second = await make(key);
    expect(await library.song(second)).toMatchObject({ title: "Our road", songKey: key, kept: false });
  });

  it("renaming any take renames every take of its song, and no other song", async () => {
    const first = await make();
    const second = await make(await keyOf(first));
    const other = await make();
    const renamed = await library.rename(second, "Storm");
    expect(renamed).toMatchObject({ id: "Storm 2", title: "Storm" });
    expect(shape((await library.list()).reverse())).toEqual([["Storm", "Storm", false], ["Storm 2", "Storm", false], [other, "Rain on the window", false]]);
  });

  it("a song copied in Finder or Explorer is found by its file, never mistaken for its original's id", async () => {
    const original = await make();
    await writeFile(path.join(folder, "Copy.flac"), "fLaC");
    await writeFile(path.join(folder, "Copy.json"), await readFile(path.join(folder, `${original}.json`), "utf8"));
    const unrelated = await make();
    await library.rename("Copy", "Renamed copy");
    expect((await library.list()).map((song) => song.id).sort()).toContain(unrelated);
    expect((await library.list()).some((song) => song.title === "Renamed copy")).toBe(true);
  });

  it("a first take in the Trash leaves its name free without a new song joining its takes", async () => {
    const first = await make();
    const second = await make(await keyOf(first));
    await library.moveToTrash(first);
    const newcomer = await make(); // gets the freed name "Rain on the window"
    expect(newcomer).toBe(first);
    expect(await keyOf(newcomer)).not.toBe(await keyOf(second));
  });

  it("keeping a take stars it and no other take of its song", async () => {
    const first = await make();
    const second = await make(await keyOf(first));
    await library.keepTake(first);
    await library.keepTake(second);
    expect((await library.list()).reverse().map((song) => song.kept)).toEqual([false, true]);
  });

  it("a song made before takes gets a key once, kept from then on", async () => {
    const id = await make();
    const record = JSON.parse(await readFile(path.join(folder, `${id}.json`), "utf8"));
    delete record.songKey;
    await writeFile(path.join(folder, `${id}.json`), JSON.stringify(record));
    const key = await keyOf(id);
    expect(await keyOf(id)).toBe(key);
  });

  it("drops a song that was canceled", async () => {
    const { songId, file } = await library.start();
    await writeFile(file, "fLaC");
    await library.discard(songId);
    expect(await readdir(folder)).toEqual([]);
  });

  it("never lets titles that differ only in letter case overwrite each other", async () => {
    // Mac and Windows disks ignore case (review, 2026-11-02).
    const first = await make();
    const { songId, file } = await library.start();
    await writeFile(file, "fLaC");
    const second = await library.finish(songId, { ...finished, text: { ...text, lyrics: "RAIN ON THE WINDOW" } });
    expect(second.id).toBe("RAIN ON THE WINDOW 2");
    // Its own old name is free again, so it keeps the number.
    expect(await library.rename(second.id, "rain on the window")).toMatchObject({ id: "rain on the window 2" });
    expect((await library.list()).map((song) => song.id).sort()).toEqual([first, "rain on the window 2"].sort());
  });

  it("can change only the letter case of its own title", async () => {
    const id = await make();
    expect(await library.rename(id, "RAIN ON THE WINDOW")).toMatchObject({ id: "RAIN ON THE WINDOW" });
  });

  it("skips other JSON files in the folder and names each song by its file", async () => {
    const id = await make();
    await writeFile(path.join(folder, "package.json"), JSON.stringify({ name: "not a song" }));
    const copy = JSON.parse(await (await import("node:fs/promises")).readFile(path.join(folder, `${id}.json`), "utf8"));
    await writeFile(path.join(folder, "copy.json"), JSON.stringify(copy));
    expect((await library.list()).map((song) => song.id).sort()).toEqual(["Rain on the window", "copy"]);
  });

  it("moves the record to the Trash even when the FLAC is already gone", async () => {
    const id = await make();
    await rm(path.join(folder, `${id}.flac`));
    await library.moveToTrash(id);
    expect(trashed).toEqual([`${id}.json`]);
  });

  it("refuses ids that would reach outside the folder", () => {
    for (const id of ["../secret", "a/b", ".hidden", ""]) expect(() => library.songFile(id)).toThrow();
  });

  it("lists nothing when the folder isn't there yet", async () => {
    expect(await new Library(path.join(folder, "missing"), async () => {}).list()).toEqual([]);
  });
});

describe("lyric times that come after the song", () => {
  it("are filed with their take, found even after a rename meanwhile", async () => {
    const id = await make();
    const take = (await library.list()).find((song) => song.id === id)!;
    const renamed = await library.rename(take.id, "Night drive");
    const timed = await library.setLines(take, [{ text: "Rain on the window", start: 11, end: 14 }]);
    expect(timed).toMatchObject({ id: renamed.id, title: "Night drive", lines: [{ start: 11 }] });
    expect((await library.song(renamed.id)).lines).toEqual([{ text: "Rain on the window", start: 11, end: 14 }]);
  });

  it("crossing a rename leave one record, renamed, with the lines", async () => {
    const id = await make();
    const take = (await library.list()).find((song) => song.id === id)!;
    const [renamed] = await Promise.all([library.rename(take.id, "Night drive"), library.setLines(take, [{ text: "Rain on the window", start: 11, end: 14 }])]);
    const songs = await library.list();
    expect(songs).toHaveLength(1);
    expect(songs[0]).toMatchObject({ id: renamed.id, title: "Night drive", lines: [{ start: 11 }] });
  });

  it("crossing a trip to the Trash leave no ghost of the take", async () => {
    const id = await make();
    const take = (await library.list()).find((song) => song.id === id)!;
    await Promise.all([library.moveToTrash(take.id), library.setLines(take, lines)]);
    expect(await library.list()).toHaveLength(0);
    expect((await readdir(folder)).filter((name) => !name.startsWith("."))).toEqual([]);
  });

  it("are dropped for a take that went to the Trash meanwhile", async () => {
    const id = await make();
    const take = (await library.list()).find((song) => song.id === id)!;
    await library.moveToTrash(take.id);
    expect(await library.setLines(take, lines)).toBeNull();
  });
});

