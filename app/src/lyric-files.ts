/**
 * The lyrics as timed files (docs/features/export-and-sharing.md): LRC, which music players light line by line,
 * and SRT subtitles, which video editors take. A line each time it's sung, in the order sung (lyric-lines.ts ›
 * cuesOf), so a chorus sung again is there again.
 */
import { GAP_SECONDS, type Cue } from "./lyric-lines.ts";

export type LyricFormat = "lrc" | "srt";

const two = (value: number) => String(value).padStart(2, "0");

/** [mm:ss.xx], LRC's hundredths. */
function lrcTime(seconds: number): string {
  const hundredths = Math.round(seconds * 100);
  return `[${two(Math.floor(hundredths / 6000))}:${two(Math.floor(hundredths / 100) % 60)}.${two(hundredths % 100)}]`;
}

/** hh:mm:ss,mmm, SRT's milliseconds. */
function srtTime(seconds: number): string {
  const milliseconds = Math.round(seconds * 1000);
  return `${two(Math.floor(milliseconds / 3_600_000))}:${two(Math.floor(milliseconds / 60_000) % 60)}:${two(Math.floor(milliseconds / 1000) % 60)},${String(milliseconds % 1000).padStart(3, "0")}`;
}

/** LRC: each line at its start, and a blank line where a pause follows, so a player clears it in a break, as the
 * window does (lyric-lines.ts › GAP_SECONDS). */
export function lrcFile(title: string, maker: string, cues: Cue[]): string {
  const lines = [`[ti:${title}]`, `[re:${maker}]`];
  cues.forEach((cue, index) => {
    lines.push(`${lrcTime(cue.start)}${cue.text}`);
    const next = cues[index + 1];
    if (!next || next.start - cue.end > GAP_SECONDS) lines.push(lrcTime(cue.end));
  });
  return `${lines.join("\n")}\n`;
}

/** SRT: each line from its start to its end, never into the next one's. */
export function srtFile(cues: Cue[]): string {
  return cues.map((cue, index) => {
    const end = Math.min(cue.end, cues[index + 1]?.start ?? cue.end);
    return `${index + 1}\n${srtTime(cue.start)} --> ${srtTime(end)}\n${cue.text}\n`;
  }).join("\n");
}
