/** A take's line times: a redone take's (song-engine.ts › redoPart), and a take's from the recognizer. */
import type { LyricLine } from "../src/shared/app-api.ts";
import type { HeardLine, LineTime } from "../src/shared/engine-protocol.ts";

// A line timed in the redone take must sit this close to the redone stretch to be believed; a heard pass this
// close to its timed neighbors.
const SLACK_SECONDS = 1;

/** A take's line times with the recognizer's hearing filling what ACE-Step left untimed, so its lyrics light up
 * and its parts can be played and redone: every line when ACE-Step judged its times implausible (`own` null:
 * half the songs or more in the card runs of 2026-11-12), else each untimed line. A whole part left untimed
 * showed dashed and unpressable, which read as broken (the store pictures, 2026-11-12). The times stay in the
 * lines' order, as a part's stretch spans its lines' times: each run of untimed lines between two timed ones
 * takes the most lines that can be timed in order from what was heard (`orderedPasses`), so a line heard only
 * in a later repeat stays untimed rather than holding back the lines after it (review, 2026-11-12); the
 * recognizer's word times were what the research measured ACE-Step's against. Null when the hearing timed no
 * line the take lacked. */
export function linesTimedByHearing(own: LyricLine[] | null, heard: HeardLine[] | null): LyricLine[] | null {
  if (!heard?.some((line) => line.passes.length > 0)) return null;
  const lines: LyricLine[] = own ?? heard.map((line) => ({ text: line.text, start: null, end: null }));
  if (lines.length !== heard.length) return null; // the same lyrics' sung lines, in order, or not this take's hearing
  const filled = [...lines];
  let changed = false;
  let runStart = 0;
  for (let index = 0; index <= lines.length; index++) {
    if (index < lines.length && !timed(lines[index]!)) continue;
    const before = lines[runStart - 1]; // timed, or none at the take's start
    const after = lines[index]; // timed, or none at its end
    for (const { line, pass } of orderedPasses(lines, heard, runStart, index, before, after)) {
      filled[line] = { text: lines[line]!.text, start: pass.start, end: pass.end };
      changed = true;
    }
    runStart = index + 1;
  }
  return changed ? filled : null;
}

function timed(line: LyricLine): line is LyricLine & LineTime {
  return line.start !== null && line.end !== null;
}

/** The longest chain of heard passes for lines from..to-1, one each, in their order, each after the one before
 * and all between the timed lines around them, a second's overlap allowed. Lines pair with the hearing by their
 * words, trimmed, as ACE-Step trims the lines it times and the hearing keeps them as written. */
function orderedPasses(lines: LyricLine[], heard: HeardLine[], from: number, to: number,
  before: LyricLine | undefined, after: LyricLine | undefined): { line: number; pass: LineTime }[] {
  const fits = ({ start, end }: LineTime) => (!before || (start > before.start! && start >= before.end! - SLACK_SECONDS))
    && (!after || (start < after.start! && end <= after.start! + SLACK_SECONDS));
  const candidates: { line: number; pass: LineTime }[] = [];
  for (let line = from; line < to; line++) {
    if (heard[line]!.text.trim() !== lines[line]!.text.trim()) continue;
    for (const pass of heard[line]!.passes) if (fits(pass)) candidates.push({ line, pass });
  }
  // Each candidate's longest chain ending there, and the one before it in that chain. A few dozen at most.
  const longest = candidates.map(() => 1);
  const previous = candidates.map(() => -1);
  for (const [at, then] of candidates.entries()) {
    for (const [earlier, first] of candidates.slice(0, at).entries()) {
      const follows = first.line < then.line && then.pass.start > first.pass.start && then.pass.start >= first.pass.end - SLACK_SECONDS;
      if (follows && longest[earlier]! + 1 > longest[at]!) {
        longest[at] = longest[earlier]! + 1;
        previous[at] = earlier;
      }
    }
  }
  const chain: { line: number; pass: LineTime }[] = [];
  for (let at = longest.indexOf(Math.max(...longest)); at >= 0; at = previous[at]!) chain.unshift(candidates[at]!);
  return chain;
}

/** The original take's times outside the redone stretch, where nothing changed, and the redone take's
 * own inside it, where the engine found them believable. Timed whole, two of three redone takes lost
 * every time (review, 2026-11-04). Both lists are every sung line in order, the same words. */
export function redoneLineTimes(original: LyricLine[] | null, redone: LyricLine[] | null,
  stretch: { start: number; end: number }): LyricLine[] | null {
  if (!original) return redone;
  return original.map((line, index) => {
    const timed = line.start !== null && line.end !== null;
    const inside = timed ? line.end! > stretch.start && line.start! < stretch.end : false;
    if (timed && !inside) return line;
    const fresh = redone?.[index];
    const believable = fresh && fresh.text === line.text && fresh.start !== null && fresh.end !== null
      && fresh.start >= stretch.start - SLACK_SECONDS && fresh.end <= stretch.end + SLACK_SECONDS;
    if (believable) return fresh;
    return inside ? { ...line, start: null, end: null } : line; // untimed before, and still untimed
  });
}
