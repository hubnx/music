/**
 * The song engine's messages, one JSON object per line. engine/music_engine/protocol.py is the source;
 * tests/song-engine.test.ts runs the real engine (on the stand-in ACE-Step) to keep these types true to it.
 * install.py writes the same kind of lines while it sets the engine up.
 */
import type { LyricLine } from "./app-api.ts";

export interface MakeSongRequest {
  type: "make_song";
  request_id: string;
  output_file: string;
  idea: string;
  lyrics: string | null;
  instrumental: boolean;
  length_seconds: number | null;
  seed: number | null;
  fallback_language: string; // the computer's language, sung when the words don't say which
  text: Omit<SongText, "length_seconds"> | null; // another take: its song's text as written; null: written anew
}

/** How a redo treats the rest of the song while the stretch is made again (protocol.py › REDO_MODES):
 * held at every step, so the new stretch follows the song's beat, or for the first step only, so it's
 * free to be a new idea. The rest is kept either way. */
export type RedoMode = "keep_beat" | "new_idea";

/** When a line is sung, in seconds into the take. */
export interface LineTime {
  start: number;
  end: number;
}

/** A line of the lyrics as the recognizer heard it (protocol.py › song_heard): how many times the take
 * sang it (0: never) and when each pass began and ended, in the order sung. A take heard before 0.1.23 kept
 * no passes (the library reads them as none): its first pass is in its line times. */
export interface HeardLine {
  text: string;
  checkable?: boolean; // false for vocables alone, absent on older hearings
  sung: number;
  passes: LineTime[];
}

/** A filed take heard by the recognizer (protocol.py › Hear): which of its lines were really sung. */
export interface HearRequest {
  type: "hear";
  request_id: string;
  file: string;
  lyrics: string;
  language: string;
}

/** A stretch of a finished song made again, the rest kept (protocol.py › RedoPart). */
export interface RedoPartRequest {
  type: "redo_part";
  request_id: string;
  output_file: string;
  source_file: string;
  caption: string;
  lyrics: string;
  language: string;
  bpm: number | null;
  key: string;
  time_signature: string;
  length_seconds: number;
  start: number;
  end: number;
  seed: number | null;
  mode: RedoMode;
  time_lines: boolean; // false for Fix this line's tries: no lyric timing to wait behind; the hearing times them
}

/** How far a restyle goes from its source (protocol.py › RESTYLE_STRENGTHS; acestep_engine.RESTYLE_SETTINGS). */
export type RestyleStrength = "close" | "balanced" | "free";
export const RESTYLE_STRENGTHS: readonly RestyleStrength[] = ["close", "balanced", "free"];
/** The longest new style the window takes for a restyle; the engine takes captions up to 2,000 characters
 * (protocol.py › LONGEST_IDEA_CHARACTERS). */
export const LONGEST_STYLE_CHARACTERS = 300;

/** A finished song made again in another style, its words, tempo, key and length kept (protocol.py › Restyle). */
export interface RestyleRequest {
  type: "restyle";
  request_id: string;
  output_file: string;
  source_file: string;
  caption: string; // the new style
  lyrics: string;
  language: string;
  bpm: number | null;
  key: string;
  time_signature: string;
  length_seconds: number;
  instrumental: boolean;
  strength: RestyleStrength;
  seed: number | null;
}

export type EngineRequest = MakeSongRequest | RedoPartRequest | RestyleRequest | HearRequest | { type: "cancel"; request_id: string } | { type: "shutdown" };

export interface Computer {
  kind: "nvidia" | "apple";
  name: string;
  memory_gb: number;
}

export interface SongText {
  caption: string;
  lyrics: string;
  bpm: number | null;
  key: string;
  time_signature: string;
  language: string;
  length_seconds: number | null;
}

export interface SongSeconds {
  writing: number;
  music: number;
  decoding: number;
  total: number;
}

export type EngineEvent =
  | { event: "loading"; stage: "models" | "engine"; fraction: number | null; bytes?: number; total_bytes?: number | null }
  | { event: "ready"; computer: Computer; settings: Record<string, unknown>; warnings: string[] }
  | { event: "progress"; request_id: string; stage: "writing" | "music"; fraction: number }
  | ({ event: "song_text"; request_id: string } & SongText)
  // length_raised_from: the length asked for, when the words needed more; lines_beyond_length: sung lines the longest song can't hold.
  | { event: "song_done"; request_id: string; output_file: string; length_seconds: number; seed: number; seconds: SongSeconds; length_raised_from: number | null; lines_beyond_length: number }
  // After song_done, once no other song waits: the lyric timing is another pass of the sound model.
  | { event: "song_lines"; request_id: string; lines: LyricLine[] | null }
  // Answers hear, in an idle moment: each sung line, in order, and how many times the take sang it.
  // mostly_unheard: the recognizer heard under half the checkable lines, so none are marked; little_singing: it recognized
  // almost no words at all (hearing.py › Heard). Both absent when the hearing itself broke. unmarked_lines: when mostly
  // unheard, the lines as heard all the same, to light those heard, never to mark one.
  | { event: "song_heard"; request_id: string; lines: HeardLine[] | null; mostly_unheard?: boolean; little_singing?: boolean;
      unmarked_lines?: HeardLine[] | null }
  // Fix this line (engine/music_engine/line_fix.py): the take with its line put back from its own singing, in output_file
  // (copy_line: the line laid in, counted from 1), or no copy passed.
  | { event: "line_fixed"; request_id: string; output_file: string; copy_line: number; fit: number }
  | { event: "line_not_fixed"; request_id: string }
  | { event: "cancelled"; request_id: string }
  | { event: "failed"; error: string; message: string; request_id?: string };

export type InstallEvent =
  | { event: "installing"; stage: "code" | "fixes" | "packages"; fraction: number | null; bytes?: number; seconds?: number }
  | { event: "installed"; python: string; ace_step: string; recogniser: string } // the recognizer's package, as install.py installed it
  | { event: "failed"; error: string; message: string };

/** Reads one line; a line that isn't an event is the engine's bug, so it throws. */
export function parseEventLine<Event extends { event: string }>(line: string): Event {
  const value: unknown = JSON.parse(line);
  if (typeof value !== "object" || value === null || typeof (value as { event?: unknown }).event !== "string") {
    throw new Error(`not an engine event: ${line.slice(0, 200)}`);
  }
  return value as Event;
}
