"""Fix this line's gap timed from its copy, measured before it's built (approved 2026-11-18).
A skipped line is never heard, so only the engine's lyric
timing can time it, and on an 8 GB card that timing failed on every song of the release gate: the button had no gap to
fill. A chorus repeats a whole number of bars later, so the gap is placed from its copy instead: the copy's own time
moved by the distance between the nearest pair of lines standing beside the gap and beside the copy alike (the same
words, both sung and timed), nearest first, before then after, up to two lines away (`gap_from_copy`).

Run on this Mac on seams runs (check_line_seams.py kept their takes whole; the app's hearing times come from
app/scripts/hearing-times.ts, so pnpm must be on the path):

    UV_CACHE_DIR=local/uv-cache UV_PYTHON_INSTALL_DIR=local/python local/tools/uv run --no-project --python 3.12 \\
      --with numpy --with soundfile python engine/check_gap_from_copy.py local/engine-check/l4-line-seams …

Two ways of seeing each take:
- **engine**: its line times as the engine gave them (a card of 16 GB or more), the gap's own time hidden;
- **hearing**: its line times from its hearing alone, as on an 8 GB card, where a skipped line has none.
For every skipped line the take sings elsewhere: whether a copy places its gap, and where against the engine's own time
for it (the go's bar: within 0.1 s at the median). Then the own-copy judgment of runs 4 and 5 (check_own_copy.py),
each copy's gap placed from that copy, against the verdicts they found (the bar: the same copy chosen, or none).
Writes gap-from-copy.json into each run's folder and the summary into local/engine-check/gap-from-copy/summary.txt.
"""
from __future__ import annotations

import json
import statistics
import subprocess
import sys
from pathlib import Path

import check_own_copy
from music_engine.line_seams import candidates, mono, words

ENGINE = Path(__file__).resolve().parent
APP = ENGINE.parent / "app"
STEPS = (-1, 1, -2, 2)  # the lines beside the gap looked at for a pair, nearest first, before then after


def gap_from_copy(times: list, heard: list[dict], index: int, copy: int) -> tuple[float, float] | None:
    """The gap's time from its copy at `copy`: the copy's own time moved by the distance between the nearest pair of lines
    beside the gap and beside the copy that sing the same words, both sung and timed. None when there's no such pair."""
    if not times[copy]:
        return None
    for step in STEPS:
        beside, mirror = index + step, copy + step
        if not (0 <= beside < len(heard) and 0 <= mirror < len(heard)) or beside == copy or mirror == index:
            continue
        if times[beside] and times[mirror] and heard[beside]["sung"] > 0 and heard[mirror]["sung"] > 0 \
                and words(heard[beside]["text"]) == words(heard[mirror]["text"]) != "":
            distance = times[beside][0] - times[mirror][0]
            return round(times[copy][0] + distance, 2), round(times[copy][1] + distance, 2)
    return None


def copies_of(heard: list[dict], index: int) -> list[int]:
    return [other for other, line in enumerate(heard) if other != index and line["sung"] > 0 and words(line["text"]) == words(heard[index]["text"]) != ""]


def candidates_from_copy(original, rate: int, song: dict, take: dict, index: int) -> list[dict]:
    """line_seams.candidates exactly, each copy's gap placed from that copy in place of the gap's own time."""
    found = []
    for other in copies_of(take["heard"], index):
        gap = gap_from_copy(take["times"], take["heard"], index, other)
        if gap is None:
            continue
        placed = {**take, "times": [gap if number == index else time for number, time in enumerate(take["times"])]}
        found += [candidate for candidate in candidates(original, rate, song, placed, index) if candidate["copy_line"] == other + 1]
    return found


def hidden(times: list, index: int | None) -> list:
    return [None if number == index else time for number, time in enumerate(times)]


def placements(folder: Path, song: dict, takes: list[dict], seen: dict[str, dict[str, list]]) -> list[dict]:
    """Every skipped line the take sings elsewhere, each copy: its gap placed from the copy, seen each way, against the
    engine's own time for the gap, and where the copy finally lands (bars, then the drums) against the frozen way."""
    rows = []
    for take in takes:
        original, rate = mono(folder / f"{take['take']}.flac")
        heard, engine_times = take["heard"], take["times"]
        for index, line in enumerate(heard):
            if line["sung"] != 0 or not copies_of(heard, index):
                continue
            frozen = {candidate["copy_line"]: candidate for candidate in candidates(original, rate, song, take, index)} if engine_times[index] else {}
            for way, times in seen.items():
                times = hidden(times[take["take"]], index)
                placed = {candidate["copy_line"]: candidate for candidate in candidates_from_copy(original, rate, song, {**take, "times": times}, index)}
                for copy in copies_of(heard, index):
                    gap = gap_from_copy(times, heard, index, copy)
                    row = {"take": take["take"], "line": index + 1, "copy_line": copy + 1, "way": way, "gap": gap,
                           "engine_gap": engine_times[index], "copy_timed": bool(times[copy])}
                    if gap and engine_times[index]:
                        row["off"] = round(gap[0] - engine_times[index][0], 2)
                    if copy + 1 in placed and copy + 1 in frozen:
                        row["shift"], row["frozen_shift"] = placed[copy + 1]["shift"], frozen[copy + 1]["shift"]
                    rows.append(row)
    return rows


def verdicts(folder: Path, seen: dict[str, dict[str, list]]) -> list[dict]:
    """Runs 4 and 5's own-copy judgment with each copy's gap placed from that copy, against what they found."""
    found = {(line["take"], line["line"]): line for line in json.loads((folder / "own-copy.json").read_text())}
    rows = []
    for way, times in seen.items():
        results = check_own_copy.run(folder, find=candidates_from_copy, times_of=lambda take, index, times=times: hidden(times[take["take"]], index),
                                     out_name=f"own-copy-gap-from-copy-{way}")
        for line in results:
            before = found[(line["take"], line["line"])]
            rows.append({"take": line["take"], "line": line["line"], "way": way, "chosen": line["chosen"], "frozen_chosen": before["chosen"],
                         "copies": line["copies"], "frozen_copies": before["copies"]})
    return rows


def hearing_times(folder: Path) -> dict[str, list]:
    printed = subprocess.run(["pnpm", "exec", "node", "scripts/hearing-times.ts", str((folder / "takes.json").resolve())], cwd=APP,
                             capture_output=True, text=True, check=True)
    return json.loads(printed.stdout)


def summary(placed: list[dict], judged: list[dict]) -> str:
    out = []
    for way in ("engine", "hearing"):
        rows = [row for row in placed if row["way"] == way]
        lines = {(row["take"], row["line"]) for row in rows}
        reached = {(row["take"], row["line"]) for row in rows if row["gap"]}
        timed = {(row["take"], row["line"]) for row in rows if row["engine_gap"]}
        off = sorted(abs(row["off"]) for row in rows if "off" in row)
        signed = [row["off"] for row in rows if "off" in row]
        moved = [row for row in rows if "shift" in row]
        same = sum(1 for row in moved if abs(row["shift"] - row["frozen_shift"]) < 0.001)
        out.append(f"{way} times: of {len(lines)} skipped lines the take sings elsewhere, a copy places the gap for {len(reached)} "
                   f"(the engine timed the gap itself for {len(timed)}, of which a copy places {len(reached & timed)}; "
                   f"a copy places {len(reached - timed)} the engine didn't time)")
        if off:
            out.append(f"  the gap placed from a copy against the engine's own time, {len(off)} copies: median {statistics.median(off):.2f} s, "
                       f"90th percentile {off[int(0.9 * (len(off) - 1))]:.2f} s, largest {off[-1]:.2f} s; signed median {statistics.median(signed):+.2f} s; "
                       f"{sum(1 for value in off if value <= 0.1)} of {len(off)} within 0.1 s")
        if moved:
            out.append(f"  where the copy finally lands (bars, then the drums): the same as the frozen way for {same} of {len(moved)} copies")
        verdict_rows = [row for row in judged if row["way"] == way]
        matched = sum(1 for row in verdict_rows if row["chosen"] == row["frozen_chosen"])
        out.append(f"  runs 4 and 5's own-copy verdicts: the same copy chosen, or none, for {matched} of {len(verdict_rows)} lines; "
                   f"fixed {sum(1 for row in verdict_rows if row['chosen'])} (frozen way {sum(1 for row in verdict_rows if row['frozen_chosen'])})")
        out += [f"    {row['take']} line {row['line']}: {row['chosen'] or 'none'} (frozen: {row['frozen_chosen'] or 'none'}; copies judged {row['copies']}, "
                f"frozen {row['frozen_copies']})" for row in verdict_rows if row["chosen"] != row["frozen_chosen"]]
    return "\n".join(out)


if __name__ == "__main__":
    all_placed, all_judged = [], []
    for run_folder in map(Path, sys.argv[1:]):
        song = json.loads((run_folder / "song.json").read_text())
        takes = json.loads((run_folder / "takes.json").read_text())
        seen = {"engine": {take["take"]: take["times"] for take in takes}, "hearing": hearing_times(run_folder)}
        placed, judged = placements(run_folder, song, takes, seen), verdicts(run_folder, seen)
        (run_folder / "gap-from-copy.json").write_text(json.dumps({"placements": placed, "verdicts": judged}, indent=1))
        all_placed += [row | {"run": run_folder.name} for row in placed]
        all_judged += [row | {"run": run_folder.name} for row in judged]
    written = summary(all_placed, all_judged)
    out = ENGINE.parent / "local" / "engine-check" / "gap-from-copy"
    out.mkdir(parents=True, exist_ok=True)
    (out / "summary.txt").write_text(written + "\n")
    print(written)
