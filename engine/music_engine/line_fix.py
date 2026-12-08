"""Fix this line (its release decided on 2026-11-18, from the measurements of runs 4 and 5): one skipped line of a
finished take put back from the take's own singing,
only where nothing would be heard as a patch, by the frozen measures in line_seams.py.

Where the take sings the line elsewhere, as a chorus does, that copy is laid over the gap: placed on the bar and lined up
with the drums, its chords checked, crossfaded and level-matched, then fine-tuned. It passes when the line is heard and
every line beside it still is, with no click, the drums where they were, and every seam measure inside the take's own
90th percentile. The best passing copy, with the better of its cuts, as laid in or fine-tuned (the brief's step 5), is
heard again in its final form and only then written. Without one, nothing is written and the take stays as it was: an
obvious patch is worse than none. It takes about a second and a hearing a copy, and gives the same answer every time.

Generated tries (a redo of the line's stretch) were measured too, and fixed 1 of 11 lines on songs the measures hadn't
seen, at a minute or two a press: they stay out of the app until a way brings back half the lines;
engine/check_line_seams.py keeps them as the test bed.

The hearing is given by the engine (acestep_engine.py › fix_line), so the tests drive this on synthetic audio.
"""
from __future__ import annotations

import collections
import logging
import shutil
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

import numpy
import soundfile

from .line_seams import (COVERS_SECONDS, NEIGHBOURS, QUIET_SEARCH, candidates, chroma, fine_tune, judge, splice, take_basics, take_spread, words)
from .line_times import line_times
from .redo_level import match_redo_level

log = logging.getLogger("music_engine")

# Where a take sang no two copies of a line to set the chords' bar: the 10th percentile of every repeat pair in Run 4's
# six takes (42 pairs). Frozen with the measures (line_seams.py).
POOLED_CHORDS_FLOOR = 0.739


@dataclass
class Outcome:
    fixed: bool  # False: no copy passed (or none was sung), and the take stays as it was
    copy_line: int | None  # the line whose singing was laid in, counted from 1
    fit: float | None


class FixCancelled(Exception):
    pass


# The take's basics (line_seams.py › take_basics), kept by file: worked out in the idle moment after a take that shows
# Fix this line is heard (prepare), so a press doesn't wait for them. A few takes are plenty: a person fixes the take
# they're looking at; a renamed take is a new file, worked out again.
_BASICS: "collections.OrderedDict[tuple[str, int, int], dict]" = collections.OrderedDict()
KEPT_BASICS = 4


def _basics(source_file: Path, original: numpy.ndarray, rate: int) -> dict:
    status = source_file.stat()
    key = (str(source_file), status.st_mtime_ns, status.st_size)
    if key not in _BASICS:
        _BASICS[key] = take_basics(original, rate)
        while len(_BASICS) > KEPT_BASICS:
            _BASICS.popitem(last=False)
    _BASICS.move_to_end(key)
    return _BASICS[key]


def offers_a_fix(heard: list[dict]) -> bool:
    """Whether a heard take would show Fix this line: a line it skipped that it sings elsewhere (the app's rule:
    app/src/shared/sung-elsewhere.ts)."""
    return any(line["sung"] == 0 and words(line["text"]) and any(other != index and copy["sung"] > 0 and words(copy["text"]) == words(line["text"])
                                                                for other, copy in enumerate(heard))
               for index, line in enumerate(heard))


def prepare(source_file: Path) -> None:
    """The take's basics worked out ahead of a press, in an idle moment after its hearing (__main__.py), for a take that
    shows Fix this line; a take without one never pays for them."""
    stereo, rate = soundfile.read(str(source_file), dtype="float32", always_2d=True)
    _basics(source_file, stereo.mean(axis=1), rate)


def fix_line(source_file: Path, output_file: Path, *, bpm: float, index: int, lines: list[dict], heard: list[dict],
             hear: Callable[[Path], list[dict] | None], cancelled: Callable[[], bool], scratch: Path) -> Outcome:
    """The take's line `index` (counted in `heard`) put back into `output_file` from the take's own singing, or nothing
    written when no copy passed. `hear(file)` is the take heard (each heard line's text and how often sung)."""
    times = line_times(lines, heard)
    if times[index] is None:
        # A skipped line is never heard, so only the engine's own timing times it; with no gap there's nowhere to lay a copy.
        # The window never offers such a line (app/src/shared/sung-elsewhere.ts › fixableLine): one here is a bug.
        raise ValueError(f"line_fix_untimed: line {index} has no time to lay a copy over")
    scratch.mkdir(parents=True, exist_ok=True)
    try:
        stereo, rate = soundfile.read(str(source_file), dtype="float32", always_2d=True)
        original = stereo.mean(axis=1)
        take = {"times": times, "heard": heard}
        spread = take_spread(original, rate, take["times"], heard, bpm, _basics(source_file, original, rate))
        best = _best_copy(source_file, stereo, original, rate, take, spread, bpm, index, hear, cancelled, scratch)
        if best is None:
            return Outcome(fixed=False, copy_line=None, fit=None)
        copy_line, verdict, written = best
        shutil.move(str(written), str(output_file))
        return Outcome(fixed=True, copy_line=copy_line, fit=verdict["fit"])
    finally:
        shutil.rmtree(scratch, ignore_errors=True)


def _still_sung(listened: list[dict] | None, heard: list[dict], index: int) -> bool:
    """The fixed take heard: its line sung now, and every line beside it the take sang still sung."""
    if listened is None or len(listened) != len(heard) or listened[index]["sung"] == 0:
        return False
    return all(listened[other]["sung"] > 0 for other in range(max(0, index - NEIGHBOURS), min(len(heard), index + NEIGHBOURS + 1))
               if other != index and heard[other]["sung"] > 0)


def _passes(verdict: dict) -> bool:
    return not verdict["rejected"] and verdict.get("fit") is not None and not verdict["outside_90th"]


def _kept(verdict: dict, as_made: numpy.ndarray, tuned: dict) -> numpy.ndarray:
    """The candidate with the better of its cuts: fine-tuned, unless that fit worse than as made (the brief's step 5)."""
    return tuned["stereo"] if verdict["fine_tune"]["kept"] else as_made


def _best_copy(source_file: Path, stereo: numpy.ndarray, original: numpy.ndarray, rate: int, take: dict, spread: dict, bpm: float,
               index: int, hear, cancelled, scratch: Path) -> tuple[int, dict, Path] | None:
    """The best copy of the line the take sang elsewhere that passes, heard in its final form (its line, counted from 1,
    its verdict and its file), or None. The cheapest tests come first and the hearing last (the brief › Speed): each copy
    is checked for its chords and room, then measured and fine-tuned as if heard, since it was heard where it came from;
    only the ones that pass are heard, once each, in the form that would be offered, best first, until one is heard."""
    found = candidates(original, rate, {"bpm": bpm}, take, index)
    if not found:
        return None
    sung = [time for time, line in zip(take["times"], take["heard"]) if time and line["sung"] > 0 and words(line["text"]) == words(take["heard"][index]["text"])]
    keys = [chroma(original[int(a * rate):int(b * rate)], rate) for a, b in sung]
    repeats = [float(numpy.corrcoef(one, other)[0, 1]) for position, one in enumerate(keys) for other in keys[position + 1:] if one is not None and other is not None]
    chords_bar = min(repeats) if repeats else POOLED_CHORDS_FLOOR
    # As if heard: the line sung (it was, where the copy came from) and every other line as the take had it. The hearing
    # of the final form checks both before anything is offered.
    as_heard = [line["sung"] for line in take["heard"]]
    as_heard[index] = 1
    passing: list[tuple[dict, dict, numpy.ndarray]] = []
    for number, candidate in enumerate(found):
        if cancelled():
            raise FixCancelled
        start, end, shift = candidate["start"], candidate["end"], candidate["shift"]
        gap_key = chroma(original[int(start * rate):int(end * rate)], rate)
        copy_key = chroma(original[int((start - shift) * rate):int((end - shift) * rate)], rate)
        if gap_key is None or copy_key is None or float(numpy.corrcoef(gap_key, copy_key)[0, 1]) < chords_bar:
            log.info("line_fix_copy line=%d copy=%d skipped=chords", index + 1, candidate["copy_line"])
            continue  # the chords under the gap aren't the copy's
        copy_index = candidate["copy_line"] - 1

        def same_beside(other: int) -> bool:  # a chorus repeating as a block lays the same words back, sung
            mirror = other - index + copy_index
            return 0 <= mirror < len(take["heard"]) and take["heard"][mirror]["sung"] > 0 \
                and words(take["heard"][mirror]["text"]) == words(take["heard"][other]["text"])
        if any(other != index and take["times"][other] and take["heard"][other]["sung"] > 0
               and min(end, take["times"][other][1]) - max(start, take["times"][other][0]) > COVERS_SECONDS and not same_beside(other)
               for other in range(max(0, index - NEIGHBOURS), min(len(take["times"]), index + NEIGHBOURS + 1))):
            log.info("line_fix_copy line=%d copy=%d skipped=covers_a_line", index + 1, candidate["copy_line"])
            continue  # it would cover a sung line beside the gap
        moved = int(round(shift * rate))
        reach = slice(int((start - QUIET_SEARCH - 0.1) * rate), int((end + QUIET_SEARCH + 0.1) * rate))
        if reach.start - moved < 0 or reach.stop - moved > len(stereo) or reach.start < 0 or reach.stop > len(stereo):
            log.info("line_fix_copy line=%d copy=%d skipped=runs_off_the_take", index + 1, candidate["copy_line"])
            continue  # the copy, with the room the fine-tune moves in, runs off the take
        try:
            laid = splice(stereo, rate, start, end, shift)
        except ValueError:
            log.info("line_fix_copy line=%d copy=%d skipped=runs_off_the_take", index + 1, candidate["copy_line"])
            continue
        file = scratch / f"copy-{number}.flac"
        soundfile.write(str(file), laid, rate, format="FLAC", subtype="PCM_16")
        match_redo_level(source_file, file, start, end)
        as_made, _ = soundfile.read(str(file), dtype="float32", always_2d=True)
        source = stereo.copy()  # the copy over the stretch the fine-tune may move its edges in
        source[reach] = stereo[reach.start - moved:reach.stop - moved]
        tuned = fine_tune(stereo, source, rate, start, end, source_file, scratch)
        verdict = judge({"line": index, "start": start, "end": end, "try": f"copy of line {candidate['copy_line']}", "seconds": 0.0, "heard": as_heard},
                        take, original, as_made.mean(axis=1), tuned, rate, spread, bpm)
        log.info("line_fix_copy line=%d copy=%d measured rejected=%s outside=%s fit=%s", index + 1, candidate["copy_line"], verdict["rejected"], verdict["outside_90th"], verdict["fit"])
        if _passes(verdict):
            passing.append((verdict, candidate, _kept(verdict, as_made, tuned)))
    for verdict, candidate, audio in sorted(passing, key=lambda found_: found_[0]["fit"]):
        if cancelled():
            raise FixCancelled
        final = scratch / f"final-{candidate['copy_line']}.flac"
        soundfile.write(str(final), audio, rate, format="FLAC", subtype=soundfile.info(str(source_file)).subtype)
        if _still_sung(hear(final), take["heard"], index):  # its one hearing, in the form that would be offered
            return candidate["copy_line"], verdict, final
        log.info("line_fix_copy line=%d copy=%d rejected=['not heard in place']", index + 1, candidate["copy_line"])
    return None
