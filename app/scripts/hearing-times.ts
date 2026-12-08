/**
 * Each kept take's line times as the app gives a take from its hearing alone (electron/line-times.ts ›
 * linesTimedByHearing), as on a card where the engine's lyric timing failed, which was every song of the 8 GB release
 * gate (2026-11-18). engine/check_gap_from_copy.py runs it to see the takes as an 8 GB card would. Prints, as JSON,
 * each take's times ([start, end], or null for a line the hearing didn't time), in the order of its hearing.
 *
 *   pnpm exec node scripts/hearing-times.ts <a run's folder>/takes.json
 */
import { readFile } from "node:fs/promises";
import { linesTimedByHearing } from "../electron/line-times.ts";
import type { HeardLine } from "../src/shared/engine-protocol.ts";

const takes = JSON.parse(await readFile(process.argv[2]!, "utf8")) as { take: string; heard: HeardLine[] }[];
const timed = Object.fromEntries(takes.map(({ take, heard }) => [take,
  (linesTimedByHearing(null, heard) ?? heard.map((line) => ({ text: line.text, start: null, end: null })))
    .map((line) => line.start !== null && line.end !== null ? [line.start, line.end] : null)]));
console.log(JSON.stringify(timed));
