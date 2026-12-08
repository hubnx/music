/**
 * The lyric video's rules (the decision: docs/features/export-and-sharing.md):
 * a phone-shaped video of the whole song with its lines lit as they're sung, drawn by lyric-video-render.ts and encoded
 * by lyric-video-encode.ts. The lines come in the order sung, each time it's sung (lyric-lines.ts › cuesOf), so a line
 * the hearing marked *Not sung* is never lit as if sung, and a chorus sung again shows again. Pure, for the tests.
 */
import { GAP_SECONDS, lineAt, type Cue } from "./lyric-lines.ts";

/** The two sizes: a phone's by default, small enough to message (about 45 MB for 3 minutes), and a larger one. */
export const VIDEO_SIZES = {
  phone: { width: 720, height: 1280, bitrate: 2_500_000 },
  larger: { width: 1080, height: 1920, bitrate: 5_000_000 },
} as const;
export type VideoSize = keyof typeof VIDEO_SIZES;

export const FRAMES_A_SECOND = 30;

/** The short address the "made with" tag carries, which the site sends home: its visits are what videos brought. */
export const TAG_ADDRESS = "music.hubnx.com/v";

/** What a frame shows at a moment: the line being sung (or, in a pause, the one coming), the line after it, and how
 * far through the song it is. */
export interface Moment {
  line: string | null;
  next: string | null;
  lit: boolean; // the line is being sung now, not waiting in a pause
  progress: number; // 0–1 through the song
}

export function momentAt(cues: Cue[], seconds: number, lengthSeconds: number): Moment {
  const progress = lengthSeconds > 0 ? Math.min(1, Math.max(0, seconds / lengthSeconds)) : 0;
  const sung = lineAt(cues, seconds);
  if (sung >= 0) return { line: cues[sung]!.text, next: cues[sung + 1]?.text ?? null, lit: true, progress };
  // In a pause, or before the first line: the line coming, unlit, once it's near; nothing in a long break.
  const coming = cues.findIndex((cue) => cue.start > seconds);
  const near = coming >= 0 && cues[coming]!.start - seconds <= COMING_SECONDS;
  return near ? { line: cues[coming]!.text, next: cues[coming + 1]?.text ?? null, lit: false, progress } : { line: null, next: null, lit: false, progress };
}

// How early a line shows, unlit, before it's sung: enough to read its first words, as karaoke does.
const COMING_SECONDS = Math.max(GAP_SECONDS, 1.5);

/** Whether a line is written right to left (Arabic, Hebrew…), for the canvas to draw it that way. */
export function rightToLeft(text: string): boolean {
  return /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/u.test(text);
}
