"""Whether a redone stretch sounds patched, measured instead of heard (builds aren't tested by ear,
decided 2026-11-11): for each redo kept by check_redo_lines.py, on this Mac, from its files.

    UV_CACHE_DIR=local/uv-cache UV_PYTHON_INSTALL_DIR=local/python local/tools/uv run --no-project \\
      --python 3.12 --with numpy --with soundfile python engine/check_redo_splices.py local/engine-check/<run> [...]

At each edge of the stretch, three things a listener would hear as a patch:
- **a jump in the sound's color**: how much the spectrum's shape changes across the edge (half a second
  either side, 48 bands in decibels, loudness taken out), against how much the same take changes across any edge of that size (its own
  verses, choruses and breaks), and against the original at the same moment;
- **a jump in loudness**: the level just after the edge against just before, less the original's there;
- **the beat kept**: inside the stretch, how closely the redo's kick and hi-hat onsets follow the
  original's (a power user's measure, 2026-11-10: 0.96 and 0.72 keeping the beat, 0.25 and 0.07 with ACE-Step's
  default).
Writes splices.json and splices.txt beside each run's results."""
from __future__ import annotations

import json
import statistics
import sys
from pathlib import Path

import numpy

from music_engine.line_seams import GUARD, HATS, KICK, LOUDNESS_SIDE, band_energies, correlation, frame_at, jump, level, mono, onsets

def measure(original_file: Path, redo_file: Path, start: float, end: float) -> dict:
    original, rate = mono(original_file)
    redo, _ = mono(redo_file)
    frames = min(len(original), len(redo))
    original, redo = original[:frames], redo[:frames]
    original_bands, redo_bands = band_energies(original, rate), band_energies(redo, rate)
    length = frames / rate
    # The take's own changes: across every moment a second apart, away from its first and last seconds.
    natural = [value for at in numpy.arange(2.0, length - 2.0, 1.0) if (value := jump(original_bands, float(at), rate)) is not None]
    typical, high = statistics.median(natural), float(numpy.percentile(natural, 90))
    edges = []
    for at in (start, end):
        if at <= 1.0 or at >= length - 1.0:
            continue  # the song's own start or end: nothing on one side to splice to
        made, was = jump(redo_bands, at, rate), jump(original_bands, at, rate)
        if made is None or was is None:
            continue
        step = (level(redo, rate, at + GUARD, at + LOUDNESS_SIDE) - level(redo, rate, at - LOUDNESS_SIDE, at - GUARD)) \
            - (level(original, rate, at + GUARD, at + LOUDNESS_SIDE) - level(original, rate, at - LOUDNESS_SIDE, at - GUARD))
        edges.append({"at": round(at, 2), "jump_db": round(made, 2), "original_jump_db": round(was, 2),
                      "excess": round((made - was) / typical, 2), "above_take_90th": made > high,
                      "loudness_step_db": round(step, 2)})
    inside = slice(frame_at(start, rate), frame_at(end, rate))
    beat = {name: correlation(onsets(original, rate, band)[inside], onsets(redo, rate, band)[inside]) for name, band in (("kick", KICK), ("hats", HATS))}
    return {"typical_jump_db": round(typical, 2), "take_90th_jump_db": round(high, 2), "edges": edges,
            "kick_kept": None if beat["kick"] is None else round(beat["kick"], 2),
            "hats_kept": None if beat["hats"] is None else round(beat["hats"], 2)}


def way_of(row: dict) -> str:
    """The way the stretch was made again: run 2 names it; run 1 says it in words."""
    if "variant" in row:
        return row["variant"]
    kind = row.get("kind", "")
    if "softer" in row["name"]:
        return "part-keep (softer caption)"
    if "word" in row["name"]:
        return "line-keep (word changed)"
    return "line-new" if "new music" in kind else "line-keep"


def summary(rows: list[dict]) -> list[str]:
    lines = ["way | redos | edges | sound jump past the original's, in the take's typical changes (median) | edges that stand out | loudness step at the edge, dB (median, largest) | kick kept | hi-hats kept"]
    for way in sorted({row["way"] for row in rows}):
        mine = [row for row in rows if row["way"] == way]
        edges = [edge for row in mine for edge in row["edges"]]
        out = [edge for edge in edges if edge["above_take_90th"] and edge["excess"] > 1]
        steps = [abs(edge["loudness_step_db"]) for edge in edges]
        kicks = [row["kick_kept"] for row in mine if row["kick_kept"] is not None]
        hats = [row["hats_kept"] for row in mine if row["hats_kept"] is not None]
        lines.append(" | ".join([
            way, str(len(mine)), str(len(edges)),
            f"{statistics.median(edge['excess'] for edge in edges):+.2f}" if edges else "—",
            f"{len(out)} of {len(edges)}",
            f"{statistics.median(steps):.1f}, {max(steps):.1f}" if steps else "—",
            f"{statistics.median(kicks):.2f}" if kicks else "—", f"{statistics.median(hats):.2f}" if hats else "—"]))
    return lines


def main(folders: list[str]) -> None:
    every: list[dict] = []
    for folder in map(Path, folders):
        results = json.loads((folder / "results.json").read_text())
        rows = []
        for redo in results["redos"]:
            if "failed" in redo or not (folder / f"{redo['name']}.flac").exists():
                continue
            measured = measure(folder / f"{redo['take']}.flac", folder / f"{redo['name']}.flac", redo["start"], redo["end"])
            rows.append({"run": folder.name, "name": redo["name"], "way": way_of(redo), "stretch_s": round(redo["end"] - redo["start"], 1), **measured})
        (folder / "splices.json").write_text(json.dumps(rows, indent=1))
        (folder / "splices.txt").write_text("\n".join(summary(rows)) + "\n")
        every += rows
        print(f"{folder.name}: {len(rows)} redos measured")
    print("\n".join(summary(every)))


if __name__ == "__main__":
    main(sys.argv[1:])
