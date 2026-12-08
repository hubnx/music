/**
 * Whether Fix this line can put a skipped line back from the take's own singing: the take sings the line elsewhere,
 * and both the skipped line and a sung copy of it have times, as the engine lays the copy over the gap by them. The engine finds its copies and pairs the times
 * by the same rules (engine/music_engine/line_seams.py › words, candidates; line_times.py): change them together. The
 * window shows the button by it; the main process accepts a press by it.
 */
import type { LyricLine } from "./app-api.ts";
import type { HeardLine, LineTime } from "./engine-protocol.ts";

/** A line's words for matching its copies: letters and digits in any script, the rest one space. */
export function lineWords(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** `lines`: the take's line times, its own filled in from its hearing (line-times.ts › linesTimedByHearing). A skipped
 * line is never heard, so only the engine's own timing can time it; where that timing failed or wasn't believed (every
 * song of the 8 GB release gate, 2026-11-18) the line isn't offered: the press would have no gap to lay the copy over,
 * and the measurements behind the release (run 4 of the redone lines) only ever had timed lines. */
export function fixableLine(heard: HeardLine[], lines: LyricLine[], index: number): boolean {
  const words = lineWords(heard[index]?.text ?? "");
  if (words === "") return false;
  const times = heardLineTimes(lines, heard);
  return times[index] !== null
    && heard.some((line, other) => other !== index && line.sung > 0 && times[other] !== null && lineWords(line.text) === words);
}

/** Each heard line's time, paired as the engine pairs them (line_times.py): in order when the lists are as long, else
 * by their trimmed words, each after the last one found. */
function heardLineTimes(lines: LyricLine[], heard: HeardLine[]): (LineTime | null)[] {
  let position = 0;
  const paired = lines.length === heard.length ? lines : heard.map((line) => {
    const found = lines.findIndex((entry, at) => at >= position && entry.text.trim() === line.text.trim());
    if (found < 0) return null;
    position = found + 1;
    return lines[found]!;
  });
  return paired.map((line) => line && line.start !== null && line.end !== null ? { start: line.start, end: line.end } : null);
}
