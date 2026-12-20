/**
 * The songs folder: each song is a FLAC and a JSON beside it, named after the song's title, so the
 * folder reads well in Finder or Explorer. A song in the making is a hidden file until it's done.
 * No Electron here (moving to the Trash comes in), so the tests run in plain Node.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { LyricLine, Song, SongRequest, TakeSource } from "../src/shared/app-api.ts";
import type { HeardLine, SongSeconds, SongText } from "../src/shared/engine-protocol.ts";
import { logError, errorName } from "./app-log.ts";

const LONGEST_TITLE = 60;
// Characters Windows or macOS refuse in a file name.
const UNSAFE_IN_FILE_NAMES = /[<>:"/\\|?*\u0000-\u001f]/g;

export interface FinishedSong {
  request: SongRequest;
  text: SongText;
  lengthSeconds: number;
  lengthRaisedFrom: number | null;
  linesBeyondLength: number;
  seed: number;
  seconds: SongSeconds;
  lines: LyricLine[] | null;
  fallbackTitle: string | null; // a redone take's song title, if no take of its song is left by the time it's done
  madeFrom: TakeSource | null; // a take made from another (Redo, Restyle): which, and how
}

export class Library {
  // Every change to the folder, one after another: a take's lines filed as the person renames, stars or
  // trashes it would otherwise cross, leaving a ghost record or losing the star (review, 2026-11-04).
  private changes: Promise<unknown> = Promise.resolve();

  constructor(
    readonly folder: string,
    private readonly moveFileToTrash: (file: string) => Promise<void>,
  ) {}

  private change<Done>(job: () => Promise<Done>): Promise<Done> {
    const done = this.changes.then(job);
    this.changes = done.catch(() => undefined); // a failed change is its caller's to report; the next still runs
    return done;
  }

  /** A new song's id until it's done, and the file the engine writes it to. */
  async start(): Promise<{ songId: string; file: string }> {
    await mkdir(this.folder, { recursive: true });
    const songId = `making-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`;
    return { songId, file: this.pendingFile(songId) };
  }

  finish(pendingId: string, finished: FinishedSong): Promise<Song> {
    return this.change(() => this.finishNow(pendingId, finished));
  }

  private async finishNow(pendingId: string, finished: FinishedSong): Promise<Song> {
    // Another take joins its song by the song's key, under the title its takes have now: one the
    // person gave while it was being made, or any take's if the first went to the Trash.
    const songKey = finished.request.songKey ?? randomUUID();
    const sibling = finished.request.songKey ? (await this.list()).find((song) => song.songKey === songKey) : undefined;
    const title = sibling?.title ?? finished.fallbackTitle ?? titleFor(finished.request, finished.text);
    const id = await this.freeName(fileNameFor(title));
    const song: Song = {
      id,
      title,
      idea: finished.request.idea,
      instrumental: finished.request.instrumental,
      text: finished.text,
      lengthSeconds: finished.lengthSeconds,
      lengthRaisedFrom: finished.lengthRaisedFrom,
      linesBeyondLength: finished.linesBeyondLength,
      heard: null,
      mostlyUnheard: false,
      littleSinging: false,
      madeFrom: finished.madeFrom,
      notFixedLines: [],
      seed: finished.seed,
      madeAt: new Date().toISOString(),
      secondsToMake: finished.seconds.total,
      lines: finished.lines,
      songKey,
      kept: false,
    };
    await rename(this.pendingFile(pendingId), this.songFile(id));
    await this.writeRecord(song);
    return song;
  }

  /** A take's lyric times, which come after it's done (protocol.py › song_lines). Found by its song
   * and the moment it was made, so a rename or a star meanwhile keeps them; null once it's gone. */
  setLines(take: Song, lines: LyricLine[] | null): Promise<Song | null> {
    return this.change(async () => {
      const current = (await this.list()).find((song) => song.songKey === take.songKey && song.madeAt === take.madeAt);
      if (!current) return null;
      const timed = { ...current, lines };
      await this.writeRecord(timed);
      return timed;
    });
  }

  /** Which of a take's lines the recognizer heard sung (protocol.py › song_heard), found as its lines are. */
  setHeard(take: Song, hearing: { heard: HeardLine[] | null; mostlyUnheard: boolean; littleSinging: boolean }): Promise<Song | null> {
    return this.change(async () => {
      const current = (await this.list()).find((song) => song.songKey === take.songKey && song.madeAt === take.madeAt);
      if (!current) return null;
      const checked = { ...current, heard: hearing.heard, mostlyUnheard: hearing.mostlyUnheard, littleSinging: hearing.littleSinging };
      await this.writeRecord(checked);
      return checked;
    });
  }

  /** A line Fix this line couldn't put back from the take's own singing: kept with the take, as the copy gives the same
   * answer every time, so the button doesn't come back after a restart. */
  markNotFixed(take: Song, index: number): Promise<Song | null> {
    return this.change(async () => {
      const current = (await this.list()).find((song) => song.songKey === take.songKey && song.madeAt === take.madeAt);
      if (!current) return null;
      const marked = { ...current, notFixedLines: [...new Set([...current.notFixedLines, index])].sort((one, other) => one - other) };
      await this.writeRecord(marked);
      return marked;
    });
  }

  async discard(pendingId: string): Promise<void> {
    await rm(this.pendingFile(pendingId), { force: true });
  }

  /** Newest first. A record that can't be read is skipped and logged, never fatal. */
  async list(): Promise<Song[]> {
    let names: string[];
    try {
      names = await readdir(this.folder);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    const songs: Song[] = [];
    for (const name of names.filter((name) => name.endsWith(".json") && !name.startsWith("."))) {
      try {
        const record: unknown = JSON.parse(await readFile(path.join(this.folder, name), "utf8"));
        // The folder may be one the person also keeps other files in, such as Downloads.
        if (!isSongRecord(record)) continue;
        // The file's name is the song's id, even after a copy or a rename in Finder or Explorer.
        // A take redone before 0.1.25 kept "redoneFrom" (always a redo); it's "madeFrom" from then on.
        const { redoneFrom, ...kept } = record as Song & { redoneFrom?: Omit<Extract<TakeSource, { kind: "redo" }>, "kind"> | null };
        const song: Song = { ...kept, lines: kept.lines ?? null, songKey: kept.songKey ?? randomUUID(), kept: kept.kept ?? false, lengthRaisedFrom: kept.lengthRaisedFrom ?? null, linesBeyondLength: kept.linesBeyondLength ?? 0, heard: heardAsKept(kept.heard), mostlyUnheard: kept.mostlyUnheard ?? false, littleSinging: kept.littleSinging ?? false, madeFrom: kept.madeFrom ?? (redoneFrom ? { kind: "redo", ...redoneFrom } : null), notFixedLines: kept.notFixedLines ?? [], id: name.slice(0, -".json".length) };
        // Songs made before takes (0.1.3 and earlier) get their key once, kept from then on.
        if (!record.songKey) await this.writeRecord(song);
        songs.push(song);
      } catch (error) {
        logError("library_record_unreadable", errorName(error));
      }
    }
    return songs.sort((first, second) => second.madeAt.localeCompare(first.madeAt));
  }

  /** Renames the song: every take of it, each to a free name. Returns the take asked about. */
  rename(songId: string, title: string): Promise<Song> {
    return this.change(() => this.renameNow(songId, title));
  }

  private async renameNow(songId: string, title: string): Promise<Song> {
    const { asked, takes } = await this.takesOf(songId);
    const cleanTitle = shortenedTo(title.trim(), LONGEST_TITLE) || asked.title;
    let renamedAsked = asked;
    for (const take of takes) {
      const id = cleanTitle === take.title ? take.id : await this.freeName(fileNameFor(cleanTitle), take.id);
      const renamed: Song = { ...take, id, title: cleanTitle };
      if (id !== take.id) {
        await rename(this.songFile(take.id), this.songFile(id));
        await rm(this.recordFile(take.id));
      }
      await this.writeRecord(renamed);
      if (take.id === songId) renamedAsked = renamed;
    }
    return renamedAsked;
  }

  /** Stars one take of its song, and unstars the others. */
  keepTake(songId: string): Promise<void> {
    return this.change(async () => {
      for (const take of (await this.takesOf(songId)).takes) {
        const kept = take.id === songId;
        if (take.kept !== kept) await this.writeRecord({ ...take, kept });
      }
    });
  }

  /** The take asked about, found by its file, not the id written inside its record (a copy in Finder
   * or Explorer carries its original's), and every take of its song, the oldest first. */
  private async takesOf(songId: string): Promise<{ asked: Song; takes: Song[] }> {
    const songs = await this.list();
    const asked = songs.find((song) => song.id === songId);
    if (!asked) throw new Error(`no such song: ${songId}`);
    return { asked, takes: songs.filter((song) => song.songKey === asked.songKey).reverse() };
  }

  /** Both files; a FLAC already deleted outside the app doesn't stop its record going too. */
  moveToTrash(songId: string): Promise<void> {
    return this.change(async () => {
      for (const file of [this.songFile(songId), this.recordFile(songId)]) {
        if (existsSync(file)) await this.moveFileToTrash(file);
      }
    });
  }

  /** The song's file, or an error for an id that would reach outside the folder. */
  songFile(songId: string): string {
    if (!songId || songId !== path.basename(songId) || songId.startsWith(".")) {
      throw new Error(`not a song id: ${songId}`);
    }
    return path.join(this.folder, `${songId}.flac`);
  }

  private recordFile(songId: string): string {
    return this.songFile(songId).replace(/\.flac$/, ".json");
  }

  private pendingFile(songId: string): string {
    return path.join(this.folder, `.${songId}.flac`);
  }

  async song(songId: string): Promise<Song> {
    return JSON.parse(await readFile(this.recordFile(songId), "utf8")) as Song;
  }

  /** Written beside it and moved into place, so a list read meanwhile never finds half a record and
   * skips the song (2026-11-04: a take's lines, filed as the window read the songs, hid the take). */
  private async writeRecord(song: Song): Promise<void> {
    const record = this.recordFile(song.id);
    // Its own name each time: two writes of one record never share a half-written file.
    const writing = path.join(this.folder, `.${path.basename(record)}.${randomBytes(4).toString("hex")}.writing`);
    await writeFile(writing, JSON.stringify(song, null, 2));
    await rename(writing, record);
  }

  /** A name no other song has, compared as Mac and Windows disks compare names: without letter case
   * and in one Unicode form, or "Lofi beats" would overwrite "lofi beats" (review, 2026-11-02). */
  private async freeName(name: string, ownId?: string): Promise<string> {
    const comparable = (file: string) => file.normalize("NFC").toLowerCase();
    const taken = new Set((await readdir(this.folder))
      .map((file) => file.replace(/\.(flac|json)$/, ""))
      .filter((id) => id !== ownId)
      .map(comparable));
    if (!taken.has(comparable(name))) return name;
    let number = 2;
    while (taken.has(comparable(`${name} ${number}`))) number += 1;
    return `${name} ${number}`;
  }
}

// A sung ad-lib in brackets at either end of a line: "(Ooh-ooh-ooh-ooh)" was once a whole title
// (Windows check, 2026-11-03).
const AD_LIB_AT_AN_END = /^\s*\([^)]*\)\s*|\s*\([^)]*\)\s*$/g;

/** The first sung line, without its ad-libs, or the idea, or what the song is. */
export function titleFor(request: SongRequest, text: SongText): string {
  const firstLine = request.instrumental
    ? undefined
    : text.lyrics.split("\n").map((line) => line.replace(AD_LIB_AT_AN_END, "").trim()).find((line) => line && !line.startsWith("["));
  // A title taken from the idea starts with a capital, as one taken from a sung line does ("a calm piano
  // piece…" sat lowercase among the others in the store screenshots, 2026-11-11).
  const idea = request.idea.trim();
  const title = firstLine ?? (idea.charAt(0).toUpperCase() + idea.slice(1));
  const shortened = [...title].length > LONGEST_TITLE ? `${shortenedTo(title, LONGEST_TITLE - 1).trimEnd()}…` : title;
  return shortened || (request.instrumental ? "Instrumental" : "Untitled song");
}

/** At most `characters` characters, counted as a person sees them, so a cut never splits an emoji in two (half of one
 * made a title no file name or download could carry: review, 2026-11-17). */
function shortenedTo(text: string, characters: number): string {
  return [...text].slice(0, characters).join("");
}

export function fileNameFor(title: string): string {
  // \p{Cs}: half an emoji, which a title cut before 0.1.40 can end with.
  const name = title.replace(/\p{Cs}/gu, "").replace(UNSAFE_IN_FILE_NAMES, "").replace(/\s+/g, " ").replace(/^[.\s]+|[.\s]+$/g, "");
  return name || "Song";
}

/** A take heard before 0.1.23 kept each line's first pass only (`first_sung_at`, now in its line times), so
 * none of its passes: its lyrics light from its line times, as before. */
function heardAsKept(heard: Partial<HeardLine>[] | null | undefined): HeardLine[] | null {
  return heard?.map((line) => ({
    text: line.text ?? "", sung: line.sung ?? 0, passes: line.passes ?? [],
    ...(line.checkable === undefined ? {} : { checkable: line.checkable }),
  })) ?? null;
}

function isSongRecord(value: unknown): value is Song {
  const song = value as Partial<Song> | null;
  return typeof song === "object" && song !== null
    && typeof song.title === "string" && typeof song.madeAt === "string"
    && typeof song.lengthSeconds === "number" && typeof song.text === "object" && song.text !== null
    && typeof song.text.lyrics === "string";
}
