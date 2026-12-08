/**
 * A Redo's line times as the app sets them, both ways (electron/line-times.ts): by the aligner, where it ran
 * (redoneLineTimes with the redone take's own timing), and by the hearing, where it ran out of memory, as on an 8 GB
 * card (redoneLineTimes with none, the redone part then timed from the redone take's hearing by linesTimedByHearing);
 * and the whole take's times by its hearing alone. For engine/check_redo_truth.py, which compares them with where the
 * lines really start. Reads a run's result.json, prints JSON.
 *
 *   pnpm exec node scripts/redo-times.ts <a redo-truth run's folder>/result.json
 */
import { readFile } from "node:fs/promises";
import { linesTimedByHearing, redoneLineTimes } from "../electron/line-times.ts";
import type { LyricLine } from "../src/shared/app-api.ts";
import type { HeardLine } from "../src/shared/engine-protocol.ts";

interface Made {
  song: string;
  failed?: string;
  stretch: { start: number; end: number };
  lines: LyricLine[];
  heard: HeardLine[] | null;
  redone_lines: LyricLine[] | null;
  redone_heard: HeardLine[] | null;
}

const { songs } = JSON.parse(await readFile(process.argv[2]!, "utf8")) as { songs: Made[] };
console.log(JSON.stringify(songs.filter((song) => !song.failed).map((song) => {
  // The take's times as the app holds them once heard (song-engine.ts › fileHeard): the engine's, the hearing filling the rest.
  const original = linesTimedByHearing(song.lines, song.heard) ?? song.lines;
  const untimedInside = redoneLineTimes(original, null, song.stretch);
  return {
    song: song.song,
    whole_by_hearing: linesTimedByHearing(null, song.heard),
    redone_by_aligner: redoneLineTimes(original, song.redone_lines, song.stretch),
    redone_by_hearing: linesTimedByHearing(untimedInside, song.redone_heard) ?? untimedInside,
  };
})));
