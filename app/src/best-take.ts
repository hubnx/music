/**
 * The best take first (docs/features/making-songs.md › Next): while a take
 * plays, the app makes another of the same words in the background and, once it's heard, says so when it sang more
 * of them. Nothing reorders under the person: the offer names the take and how many more lines it sang, and every
 * take stays in the list. These are its rules; src/studio-view.ts runs them.
 */
import { shortPartName, vocablesOnly } from "./lyric-lines.ts";
import type { Song } from "./shared/app-api.ts";

/** How a take ranks: first the choruses whose opening line was sung (an occasion's name opens each chorus, and
 * its name in every chorus was the measured gap: features/making-songs.md), then the lines with words sung at all. */
export interface Sung {
  chorusStarts: number;
  lines: number;
}

/** The computer's power, as the window reads it (navigator.getBattery): on a laptop's battery, fewer extra takes. */
export interface Power {
  onBattery: boolean;
  level: number | null; // 0–1; null where the computer doesn't say
}

// A take under this long on a card leaves time for two more while one is heard; a Mac's take is about a minute.
const FAST_SECONDS = 30;
// Below this, on battery, no extra take: Songbrew shouldn't be what drains it.
const LOW_BATTERY = 0.3;
// The bad-take guard: a take with no singing is made again at most this often, then said plainly.
export const GUARD_RETRIES = 2;

/** What a take sang, once the recognizer heard it; null until then, or for an instrumental. A take mostly unheard
 * has no lines marked, so it counts as none sung, and an offer over it says so (Offer › clearer). */
export function sungOf(take: Song): Sung | null {
  if (take.instrumental) return null;
  if (take.mostlyUnheard || take.littleSinging) return { chorusStarts: 0, lines: 0 };
  if (!take.heard) return null;
  const heard = take.heard;
  return {
    chorusStarts: chorusStarts(take.text.lyrics).filter((index) => (heard[index]?.sung ?? 0) > 0).length,
    lines: heard.filter((line) => line.sung > 0 && !vocablesOnly(line.text)).length,
  };
}

/** A take of words where the recognizer heard almost none of the lyrics' words in order (hearing.py › little_singing,
 * MATCHED_AT_LEAST): little or no singing, as ACE-Step's silent songs (its issue 1260) or a voice buried in the music.
 * The guard makes it again. Not "over half the lines unheard" (mostlyUnheard), which fired on 7 of 99 good takes, songs
 * heard in another language among them, against none for this (the recognizer's last measuring run). */
export function voiceless(take: Song): boolean {
  return !take.instrumental && take.littleSinging;
}

/** How many extra takes to make after this one: none on a low battery, one on battery or on a Mac, two where a take
 * is quick; a voiceless take is made again whatever the power, up to GUARD_RETRIES. */
export function extrasAllowed(take: Song, power: Power): number {
  if (take.instrumental) return 0; // no words to count
  if (voiceless(take)) return GUARD_RETRIES;
  if (power.onBattery && power.level !== null && power.level < LOW_BATTERY) return 0;
  if (power.onBattery) return 1;
  return take.secondsToMake < FAST_SECONDS ? 2 : 1;
}

export interface Offer {
  take: Song;
  moreLines: number; // with words, sung at all
  moreChorusStarts: number;
  clearer: boolean; // over a take mostly unheard, whose lines weren't counted: said as clearer singing, not a number
}

/** The take to offer: the best of the others, when it sang more than the one the person has, and by how much. */
export function offerFor(current: Song, others: Song[]): Offer | null {
  const mine = sungOf(current);
  if (!mine) return null;
  let best: { take: Song; sung: Sung } | null = null;
  for (const take of others) {
    const sung = sungOf(take);
    if (take.id !== current.id && sung && (!best || ranksAbove(sung, best.sung))) best = { take, sung };
  }
  if (!best || !ranksAbove(best.sung, mine)) return null;
  return { take: best.take, moreLines: best.sung.lines - mine.lines, moreChorusStarts: best.sung.chorusStarts - mine.chorusStarts,
    clearer: current.mostlyUnheard || current.littleSinging };
}

/** Whether a gain is worth saying: two lines or more, or a chorus opening more (an occasion's name). One line is
 * within the recognizer's own misses, and offering it would teach people to ignore the offer (review
 * gate 2, 2026-11-14); those are counted, not offered. */
export function worthOffering(offer: Offer): boolean {
  return offer.clearer || offer.moreLines >= 2 || offer.moreChorusStarts >= 1;
}

function ranksAbove(one: Sung, other: Sung): boolean {
  return one.chorusStarts !== other.chorusStarts ? one.chorusStarts > other.chorusStarts : one.lines > other.lines;
}

/** The sung lines (labels and blank lines left out, as the hearing counts them) that open a chorus. */
function chorusStarts(lyrics: string): number[] {
  const starts: number[] = [];
  let index = 0;
  let opensChorus = false;
  for (const line of lyrics.split("\n")) {
    const label = /^\[(.+)\]$/.exec(line.trim())?.[1];
    if (label) {
      opensChorus = /^chorus\b/i.test(shortPartName(label).trim());
      continue;
    }
    if (!line.trim()) continue;
    if (opensChorus) starts.push(index);
    opensChorus = false;
    index += 1;
  }
  return starts;
}
