/**
 * The end of the app's logs, for a feedback report's details (feedback.ts › detailsWithLogs), which the person
 * sees before it's sent: app.log, install.log and engine.log, each its newest lines within a share of the
 * report's room. Never a song's words or its file: ACE-Step's lines that echo them aren't written any more
 * (engine/music_engine/__main__.py › _quiet_ace_step); here a song file's path shows as <a song's file>, any line
 * holding a song's title, idea, caption or lyric line is left out and counted, and a home folder shows as ~.
 * Words are matched four in a row (a phrase under four words, whole), each line looked up in sets: substring
 * searches took seconds on a large library, on the main process (review, 2026-11-12).
 */
import { open } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import type { Song } from "../src/shared/app-api.ts";
import path from "node:path";

const LOGS = ["app.log", "install.log", "engine.log"] as const;
const READ_AT_MOST = 512 * 1024; // of each log's end: more than a report has room for
const RUN = 4; // words in a row that tell a song's words from a log's
// A title or line under four words and shorter than this ("Oh yeah", "Hold on") would match ordinary log lines.
const SHORTEST_PHRASE = 8;
const SONG_FILE_END = String.raw`[^\n]*?\.(?:flac|json|mp3|wav|lrc|srt)\b`;
// Any user's home folder, as each system and Python's repr write it: /Users/name, /home/name, C:\Users\Name Surname,
// C:\\Users\\NAME~1 (Windows' short name in TEMP).
const HOME_FOLDERS = [/[A-Za-z]:(?:\\\\|\\|\/)Users(?:\\\\|\\|\/)[^\\/'"\n]+?(?=\\|\/|'|"|$)/gi, /\/(?:Users|home)\/[^/\s'"]+/g];

export async function logsForFeedback(folder: string, songs: Song[], songsFolders: string[], room: number): Promise<string> {
  const phrases = phrasesOf(songs);
  const songFiles = songsFolders.map((songsFolder) => new RegExp(`(?:${spellings(songsFolder).map(escaped).join("|")})[\\\\/]+${SONG_FILE_END}`, "gi"));
  // The home as Node sees it, and the real one where they differ (a Mac App Store copy's is its sandbox's).
  const homes = [...new Set([homedir(), userInfo().homedir].flatMap(spellings))].map((home) => new RegExp(escaped(home), "gi"));
  const sections: string[] = [];
  let left = room;
  for (const [index, name] of LOGS.entries()) {
    const text = await readEnd(path.join(folder, name));
    if (text === null) continue;
    const share = Math.floor(left / (LOGS.length - index));
    const lines: string[] = [];
    let leftOut = 0;
    for (const raw of text.split("\n")) {
      // Windows' Python ends lines with \r\n; a progress bar rewrites its line with carriage returns, its last state the line.
      const ended = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
      let line = ended.slice(ended.lastIndexOf("\r") + 1).trimEnd();
      for (const songFile of songFiles) line = line.replace(songFile, "<a song's file>");
      for (const home of [...homes, ...HOME_FOLDERS]) line = line.replace(home, "~");
      if (!line) continue;
      if (holdsSongWords(line, phrases)) leftOut += 1;
      else lines.push(line);
    }
    const heading = (count: number) => `--- ${name}, its last ${count === 1 ? "line" : `${count} lines`}`
      + `${leftOut ? ` (${leftOut} left out: they held a song's words)` : ""} ---`;
    const kept: string[] = [];
    let length = heading(lines.length).length + 1;
    for (let at = lines.length - 1; at >= 0 && length + lines[at]!.length + 1 <= share; at--) {
      kept.push(lines[at]!);
      length += lines[at]!.length + 1;
    }
    if (!kept.length && !leftOut) continue;
    const section = [heading(kept.length), ...kept.reverse()].join("\n");
    sections.push(section);
    left -= section.length + 1;
  }
  return sections.join("\n");
}

interface Phrases {
  runs: Set<string>; // every four words in a row of a song's title, idea, caption and lyric lines
  whole: Set<string>; // those under four words, whole, when long enough to say something
}

function wordsOf(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
}

/** Each song's title, idea, caption and lyric lines, without the part tags ([Chorus]) every song shares. */
function phrasesOf(songs: Song[]): Phrases {
  const phrases: Phrases = { runs: new Set(), whole: new Set() };
  for (const song of songs) {
    const lyricLines = song.text.lyrics.split("\n").map((line) => line.replace(/\[[^\]]*\]/g, ""));
    for (const text of [song.title, song.idea, song.text.caption, ...lyricLines]) {
      const words = wordsOf(text);
      if (words.length >= RUN) for (let at = 0; at + RUN <= words.length; at++) phrases.runs.add(words.slice(at, at + RUN).join(" "));
      else if (text.trim().length >= SHORTEST_PHRASE) phrases.whole.add(words.join(" "));
    }
  }
  return phrases;
}

function holdsSongWords(line: string, phrases: Phrases): boolean {
  const words = wordsOf(line);
  for (let size = 1; size <= RUN; size++) {
    const found = size === RUN ? phrases.runs : phrases.whole;
    for (let at = 0; at + size <= words.length; at++) if (found.has(words.slice(at, at + size).join(" "))) return true;
  }
  return false;
}

/** A folder as logs write it: as given, with forward slashes, and with backslashes doubled as Python's repr writes them. */
function spellings(folder: string): string[] {
  return [...new Set([folder, folder.replaceAll("\\", "/"), folder.replaceAll("\\", "\\\\")])];
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function readEnd(file: string): Promise<string | null> {
  const handle = await open(file, "r").catch(() => null);
  if (!handle) return null;
  try {
    const { size } = await handle.stat();
    const start = Math.max(0, size - READ_AT_MOST);
    const { buffer, bytesRead } = await handle.read({ buffer: Buffer.alloc(size - start), position: start });
    const text = buffer.subarray(0, bytesRead).toString("utf8");
    return start > 0 ? text.slice(text.indexOf("\n") + 1) : text; // from the first whole line
  } finally {
    await handle.close();
  }
}
