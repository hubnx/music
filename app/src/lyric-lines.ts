/** Which lyric line is sung when: the engine's line timings and the recognizer's hearing matched to the
 * lyrics the window shows. */
import type { LyricLine } from "./shared/app-api.ts";
import type { HeardLine, LineTime } from "./shared/engine-protocol.ts";

export interface LyricRow {
  text: string;
  part: boolean; // [Verse], [Chorus]: a label, never sung
  note: string | null; // a part's description, lowercase: its label's ("Intro - Synth arpeggio") and lines like [Synth melody] after it
  time: LineTime | null; // when it's sung, if the engine's timing was believable
  heard: HeardLine | null; // what the recognizer heard of it, once it has heard the take
}

// What names a part, rather than describing what plays in it: a bracketed line naming none ("[Synth melody and
// drum beat]") straight after a part's label is that part's note, so every instrumental part reads alike, one
// label and its note (a review of the store pictures, 2026-11-12).
const NAMES_A_PART = /\b(intro|verse|pre-?chorus|chorus|post-?chorus|bridge|outro|hook|refrain|interlude|breakdown|drop|coda|solo|instrumental)\b/i;

// A pause in the singing longer than this lights no line, as in an instrumental break.
export const GAP_SECONDS = 2;

// Sounds sung for their sound ("Ee-ya", "Ooh", "Mmm-hmm", "Shalala"), as written once their drawn-out letters are
// ("Ooooh" as "oh"). The recognizer rarely writes them down: in the demo video's films (0.1.30, 2026-11-12) each
// line of them alone was heard as never sung, 12 of 12, against about a third of the lines with words.
const VOCABLES = new Set(["ah", "ay", "ba", "da", "do", "eh", "ha", "hey", "hm", "ho", "huh", "la", "mhm", "na", "nah", "oh",
  "sha", "uh", "whoa", "wo", "woah", "ya", "yay", "ye", "yeah", "yo"]);
const VOCABLE_LETTERS = new Set(["a", "e", "m", "o"]); // only as a whole word ("Mmm", "Oooo"): "mama" is a word

/** A line of vocables alone ("Ee-ya ee-ya", "(Ooh, ooh)", "Oh yeah!", "Shalala"), which the recognizer can't check.
 * A word in any other script, or a number, makes it a line with words ("Oh 사랑해": review, 2026-11-12). */
export function vocablesOnly(text: string): boolean {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.length > 0 && words.every((word) => {
    const sound = word.replace(/(.)\1+/g, "$1");
    return VOCABLE_LETTERS.has(sound) || inSyllables(sound);
  });
}

/** Whether a sound splits into vocables one after another ("shalala", "uhhuh", "yeahyeah"). */
function inSyllables(sound: string): boolean {
  const splits = [true]; // splits[end]: whether sound's first `end` letters split so
  for (let end = 1; end <= sound.length; end++) {
    splits[end] = [2, 3, 4].some((size) => end >= size && splits[end - size] === true && VOCABLES.has(sound.slice(end - size, end)));
  }
  return splits[sound.length] === true;
}

/** Only older hearings need the window to decide which lines have words. */
export function isCheckable(line: HeardLine): boolean {
  return line.checkable ?? !vocablesOnly(line.text);
}

/** A line the singer skipped, as the hearing tells it: never heard, though it has words the recognizer would
 * have written down. A line of vocables alone is neither marked *Not sung* nor counted. */
export function heardSkipped(line: HeardLine): boolean {
  return line.sung === 0 && isCheckable(line);
}

/** A line as sung once: its words and when. */
export interface Cue extends LineTime {
  text: string;
}

/** The lyrics line by line, each sung line with its time and, once the take is heard, what was heard of it.
 * The engine sends every sung line in order (section names and blank lines left out), so lines pair up in
 * order; the words must agree, which keeps a repeated chorus line from taking another's time, and a short
 * look ahead lets one line the engine split differently not throw off the rest. The hearing names every
 * written sung line, so it pairs one for one, its text checked. */
export function timeLyrics(lyrics: string, timed: LyricLine[] | null, heard: HeardLine[] | null = null): LyricRow[] {
  let next = 0;
  let heardNext = 0;
  const timeOf = (line: string): LineTime | null => {
    const words = wordsOf(line);
    if (!timed || !words) return null;
    for (let ahead = next; ahead < Math.min(next + 3, timed.length); ahead += 1) {
      const entry = timed[ahead]!;
      if (wordsOf(entry.text) === words) {
        next = ahead + 1;
        return entry.start !== null && entry.end !== null ? { start: entry.start, end: entry.end } : null;
      }
    }
    return null;
  };
  const rows: LyricRow[] = [];
  for (const line of lyrics.split("\n")) {
    const label = /^\[(.+)\]$/.exec(line.trim())?.[1]?.trim();
    const last = rows.findLast((row) => row.text.trim());
    if (label && last?.part && !NAMES_A_PART.test(label)) {
      last.note = last.note ? `${last.note}, ${label.toLowerCase()}` : label.toLowerCase();
      continue;
    }
    if (label) {
      const note = label.replace(shortPartName(label), "").replace(/^\s*(?:[:(]|[-–—])\s*|\)\s*$/g, "").trim();
      rows.push({ text: label, part: true, note: note ? note.toLowerCase() : null, time: null, heard: null });
      continue;
    }
    const verdict = heard && line.trim() ? heard[heardNext++] : undefined;
    rows.push({ text: line, part: false, note: null, time: timeOf(line), heard: verdict && verdict.text.trim() === line.trim() ? verdict : null });
  }
  // A blank line beside a part's label goes: the space around every label is the window's own, the same for each.
  return rows.filter((row, index) => row.part || row.text.trim()
    || !(rows.slice(0, index).findLast((other) => other.text.trim())?.part || rows.slice(index + 1).find((other) => other.text.trim())?.part));
}

// Lines light this much later than either timing places them: against people's labels, the hearing lit lines a median
// 0.45 s early, and the engine's aligner ran early with it (JamendoLyrics, 22 songs, 2026-11-18). For what people
// see and save only (the lit line, the phone, the lyric video, the lyric files): a Redo's stretch (songParts) and Fix
// this line keep the times they were measured on.
export const LIT_LATER_SECONDS = 0.45;

/** When the rows are sung, in the order sung, for the lit line: every pass the recognizer heard, once it has
 * heard the take, so a part sung again lights again and a line never sung never lights; until then, or for
 * a take heard before its passes were kept, each row's line time, in the written order. LIT_LATER_SECONDS later. */
export function whenSung(rows: LyricRow[]): { row: number; time: LineTime }[] {
  const byHearing = rows.some((row) => (row.heard?.passes.length ?? 0) > 0);
  return rows.flatMap((row, index) => (byHearing ? row.heard?.passes ?? [] : row.time ? [row.time] : [])
    .map((time) => ({ row: index, time: { start: time.start + LIT_LATER_SECONDS, end: time.end + LIT_LATER_SECONDS } })))
    .sort((one, other) => one.time.start - other.time.start);
}

/** The lines in the order sung, each time it's sung (whenSung): what the lyric files carry (lyric-files.ts). */
export function cuesOf(rows: LyricRow[]): Cue[] {
  return whenSung(rows).map(({ row, time }) => ({ text: rows[row]!.text.trim(), ...time }));
}

/** Which of the lines, in the order sung, is being sung at this moment: -1 before the first, or in a pause. */
export function lineAt(lines: LineTime[], seconds: number): number {
  const current = lines.findLastIndex((line) => line.start <= seconds);
  return current >= 0 && seconds <= lines[current]!.end + GAP_SECONDS ? current : -1;
}

function wordsOf(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

export interface SongPart {
  label: string; // the section's name, as [Chorus: Female Vocal] gives it
  name: string; // its short name, numbered when it repeats ("Chorus 2"), for buttons and progress
  stretch: LineTime | null; // what making it again covers; null when none of its lines were timed
  sung: boolean; // it has lines to sing; an instrumental break or a stage direction has none
}

// A redone part reaches a little past its timed lines, a line's time can be a second off (Whisper,
// 2026-11-04), but stops halfway to the next part's, and an untimed line at its edge runs it out to
// its neighbors' (review, 2026-11-04: a third of parts missed an edge line or cut into the next).
const BEFORE_SECONDS = 0.5;
const AFTER_SECONDS = 1;
// Room for a phrase: ACE-Step's tutorial recommends 3 s or more, and its own floor is 40 ms.
const SHORTEST_SECONDS = 2;

// The text model often adds a performance note to a section's name ("Verse 1: Male Rap", "Intro - Guitar &
// Drums"): the strip and the buttons name the part by what comes before it, so a strip of six parts reads
// whole instead of "Verse …", "Ch…" (the store screenshots, 2026-11-11). The lyrics keep the note.
const NOTE_AFTER = /\s*(?::|\s[-–—]\s|\().*$/;

/** A section's name without the performance note the text model may add to it. */
export function shortPartName(label: string): string {
  return label.replace(NOTE_AFTER, "").trim() || label;
}

/** Each named part of the song, in order, with the stretch making it again would cover. */
export function songParts(rows: LyricRow[], lengthSeconds: number): SongPart[] {
  const groups: { label: string; lines: LyricRow[] }[] = [];
  for (const row of rows) {
    if (row.part) groups.push({ label: row.text, lines: [] });
    else if (groups.length && row.text.trim()) groups.at(-1)!.lines.push(row);
  }
  const ranges = groups.map(({ lines }) => {
    const times = lines.flatMap((line) => (line.time ? [line.time] : []));
    return times.length ? { start: Math.min(...times.map((time) => time.start)), end: Math.max(...times.map((time) => time.end)) } : null;
  });
  const counts = new Map<string, number>();
  for (const { label } of groups) counts.set(shortPartName(label), (counts.get(shortPartName(label)) ?? 0) + 1);
  const seen = new Map<string, number>();
  return groups.map((group, index) => {
    const short = shortPartName(group.label);
    const nth = (seen.get(short) ?? 0) + 1;
    seen.set(short, nth);
    const name = counts.get(short)! > 1 ? `${short} ${nth}` : short;
    const range = ranges[index];
    if (!range) return { label: group.label, name, stretch: null, sung: group.lines.length > 0 };
    const before = Math.max(0, ...ranges.slice(0, index).flatMap((other) => (other ? [other.end] : [])));
    const after = ranges.slice(index + 1).find((other) => other !== null)?.start ?? lengthSeconds;
    let start = !group.lines[0]?.time ? before : Math.max(range.start - BEFORE_SECONDS, (before + range.start) / 2);
    let end = !group.lines.at(-1)?.time ? after : Math.min(range.end + AFTER_SECONDS, (range.end + after) / 2);
    if (end - start < SHORTEST_SECONDS) {
      end = Math.min(lengthSeconds, start + SHORTEST_SECONDS);
      start = Math.max(0, end - SHORTEST_SECONDS);
    }
    return { label: group.label, name, stretch: { start: round(start), end: round(end) }, sung: true };
  });
}

function round(seconds: number): number {
  return Math.round(seconds * 100) / 100;
}
