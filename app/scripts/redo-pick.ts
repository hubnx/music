/**
 * The part of a take a person would make again, picked from its line times as the app has them once the take is heard
 * (electron/song-engine.ts › fileHeard: the engine's own times, the hearing filling what they left; then
 * src/lyric-lines.ts › songParts): the second part with a stretch, often the first chorus, as check_redo_lines.py picks.
 * engine/check_redo_agreement.py runs it on the card, so its Redo covers what the app's Redo would. Reads a JSON file
 * {lyrics, lines, heard, length}; prints {part: {start, end, name} | null, lines: the take's line times as the app has them}.
 *
 *   node scripts/redo-pick.ts <take.json>
 */
import { readFile } from "node:fs/promises";
import { linesTimedByHearing } from "../electron/line-times.ts";
import { songParts, timeLyrics } from "../src/lyric-lines.ts";
import type { LyricLine } from "../src/shared/app-api.ts";
import type { HeardLine } from "../src/shared/engine-protocol.ts";

const { lyrics, lines, heard, length } = JSON.parse(await readFile(process.argv[2]!, "utf8")) as
  { lyrics: string; lines: LyricLine[] | null; heard: HeardLine[] | null; length: number };
const timed = linesTimedByHearing(lines, heard) ?? lines;
const parts = songParts(timeLyrics(lyrics, timed, heard), length).filter((part) => part.sung && part.stretch);
const part = parts[1] ?? parts[0];
console.log(JSON.stringify({ part: part ? { start: part.stretch!.start, end: part.stretch!.end, name: part.name } : null, lines: timed }));
