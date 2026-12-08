"""Fix this line from the take's own singing (the feature's gate 2): when the take sings the
skipped line somewhere else, as a chorus does, that sung copy is laid over the gap, in the take's own voice, with no
card and about a second of waiting. Run on this Mac on a seams run (check_line_seams.py kept its takes whole):

    UV_CACHE_DIR=local/uv-cache UV_PYTHON_INSTALL_DIR=local/python local/tools/uv run --no-project \\
      --python 3.12 --with numpy --with soundfile python engine/check_own_copy.py local/engine-check/<card>-line-seams

For each skipped line, each copy of it the take sang is a candidate:
1. **Placed on the beat**: the copy's distance from the gap snapped to whole bars (whole beats if no bar fits), so it
   lands at the same place in the bar, then lined up with the drums themselves (the song's tempo isn't exactly its
   nominal one: over 30 to 100 s a bar's snap alone drifted 48 to 83 ms, the first run). The cut is the copy's own
   line with a breath each side, each edge moved to the quietest point within 0.15 s, and it must leave the sung lines
   beside the gap untouched, unless the copy's own line there sings the same words (a chorus repeating as a block).
2. **The chords checked**: the pitch classes under the cut against those under the copy, which must agree at least as
   well as the take's own repeats of that line agree with each other; where the take sang no two copies, as well as
   the 10th percentile of every repeat pair in every take of the run (gate 2: with no bar, nothing was checked).
3. **Laid in, then fine-tuned** as a generated try is (measure_line_seams.py › fine_tune): each edge at the quietest
   point near it, its crossfade (10 to 80 ms) the one that clicks least, the level matched by `redo_level.py`. The
   seams are judged on the fine-tuned cut, the copy itself as first laid in.
4. **Judged as a generated try is** (measure_line_seams.py's rejections, seam measures and ranking). The line is heard
   in the copy, and the take is unchanged outside the cut, so its hearing is inferred: a cut that covers a sung line
   beside it is rejected. The app hears every candidate again before offering it.

Writes own-copy.json and own-copy.txt into the run's folder, laid out as seams.txt is; the spliced takes' windows go
in its own-copy/ folder, to listen to.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy
import soundfile

from music_engine.line_seams import COVERS_SECONDS, NEIGHBOURS, PERCENTILE, QUIET_SEARCH, candidates, chroma, fine_tune, judge, mono, splice, take_spread, words

from music_engine.redo_level import match_redo_level

WINDOW_SECONDS = 8.0


def run(folder: Path, find=candidates, times_of=None, out_name: str = "own-copy") -> list[dict]:
    """`find`: the candidates for a line (line_seams.py › candidates); `times_of(take, index)`: the take's line times to judge
    it by, with the line at `index` hidden when it isn't None (check_gap_from_copy.py's variants); the windows go in
    `out_name`/."""
    song = json.loads((folder / "song.json").read_text())
    seams = {(line["take"], line["line"]): line for line in json.loads((folder / "seams.json").read_text())}
    takes = {take["take"]: take for take in json.loads((folder / "takes.json").read_text())}
    if times_of:
        takes = {name: {**take, "times": times_of(take, None)} for name, take in takes.items()}
    out = folder / out_name
    out.mkdir(exist_ok=True)
    # Every repeat pair in every take: their 10th percentile is the chords' bar where a take sang no two copies of a line.
    pooled = []
    for take in takes.values():
        audio, rate = mono(folder / f"{take['take']}.flac")
        sung = [(words(line["text"]), time) for line, time in zip(take["heard"], take["times"]) if time and line["sung"] > 0]
        for text_of in {text_of for text_of, _ in sung}:
            keys = [chroma(audio[int(a * rate):int(b * rate)], rate) for same, (a, b) in sung if same == text_of]
            pooled += [float(numpy.corrcoef(one, other)[0, 1]) for i, one in enumerate(keys) for other in keys[i + 1:] if one is not None and other is not None]
    pooled_bar = round(float(numpy.percentile(pooled, 10)), 3) if pooled else None
    results = []
    for (name, number), generated in seams.items():
        take, index = takes[name], number - 1
        if times_of:
            take = {**take, "times": times_of(take, index)}
        original_file = folder / f"{name}.flac"
        original, rate = mono(original_file)
        stereo, _ = soundfile.read(str(original_file), dtype="float32", always_2d=True)
        spread = take_spread(original, rate, take["times"], take["heard"], song["bpm"])
        # How well the take's own sung copies of this line agree with each other: the bar the chords must meet.
        copies = [time for time, line in zip(take["times"], take["heard"]) if time and line["sung"] > 0 and words(line["text"]) == words(take["heard"][index]["text"])]
        keys = [chroma(original[int(a * rate):int(b * rate)], rate) for a, b in copies]
        repeats = [float(numpy.corrcoef(one, other)[0, 1]) for i, one in enumerate(keys) for other in keys[i + 1:] if one is not None and other is not None]
        verdicts = []
        for candidate in find(original, rate, song, take, index):
            start, end = candidate["start"], candidate["end"]
            row = {"try": f"copy of line {candidate['copy_line']}", **candidate}
            gap_key, copy_key = chroma(original[int(start * rate):int(end * rate)], rate), chroma(original[int((start - candidate["shift"]) * rate):int((end - candidate["shift"]) * rate)], rate)
            row["chords"] = None if gap_key is None or copy_key is None else round(float(numpy.corrcoef(gap_key, copy_key)[0, 1]), 3)
            row["chords_bar"] = round(min(repeats), 3) if repeats else pooled_bar
            row["chords_bar_from"] = "this take's repeats" if repeats else f"the run's {len(pooled)} repeat pairs, 10th percentile"
            # A sung line beside the gap may be covered only where the copy's own line beside it sings the same words (a
            # chorus repeats as a block): the cut then lays the same words back, sung.
            copy_index = candidate["copy_line"] - 1

            def same_beside(other: int) -> bool:
                mirror = other - index + copy_index
                return 0 <= mirror < len(take["heard"]) and take["heard"][mirror]["sung"] > 0 \
                    and words(take["heard"][mirror]["text"]) == words(take["heard"][other]["text"])
            covers = [other + 1 for other in range(max(0, index - NEIGHBOURS), min(len(take["times"]), index + NEIGHBOURS + 1))
                      if other != index and take["times"][other] and take["heard"][other]["sung"] > 0
                      and min(end, take["times"][other][1]) - max(start, take["times"][other][0]) > COVERS_SECONDS and not same_beside(other)]
            try:
                spliced = splice(stereo, rate, start, end, candidate["shift"])
            except ValueError as error:
                verdicts.append(row | {"rejected": [str(error)]})
                continue
            whole = out / f"{name}-line{number}-copy{candidate['copy_line']}.flac"
            soundfile.write(str(whole), spliced, rate, format="FLAC", subtype="PCM_16")
            match_redo_level(original_file, whole, start, end)
            matched, _ = soundfile.read(str(whole), dtype="float32", always_2d=True)
            whole.unlink()
            # The copy over the whole stretch the fine-tune may move its edges in, for it to cut from.
            source = stereo.copy()
            reach = slice(int((start - QUIET_SEARCH - 0.1) * rate), int((end + QUIET_SEARCH + 0.1) * rate))
            moved = int(round(candidate["shift"] * rate))
            if reach.start - moved < 0 or reach.stop - moved > len(stereo) or reach.start < 0 or reach.stop > len(stereo):
                verdicts.append(row | {"rejected": ["the copy runs off the take"]})
                continue
            source[reach] = stereo[reach.start - moved:reach.stop - moved]
            tuned = fine_tune(stereo, source, rate, start, end, original_file, out)
            first, last = max(0.0, start - WINDOW_SECONDS), min(len(original) / rate, end + WINDOW_SECONDS)
            window = out / f"{name}-line{number}-copy{candidate['copy_line']}-window.flac"  # to listen to: the fine-tuned cut
            soundfile.write(str(window), tuned["audio"][int(first * rate):int(last * rate)], rate, format="FLAC", subtype="PCM_16")
            inferred = [line["sung"] for line in take["heard"]]
            inferred[index] = 1  # the copy was heard sung where it was; the app hears it again here before offering it
            verdict = judge({"line": index, "start": start, "end": end, "try": row["try"], "seconds": 0.0, "heard": inferred},
                            take, original, matched.mean(axis=1), tuned, rate, spread, song["bpm"])
            if covers:
                verdict["rejected"].append(f"covers line {', '.join(map(str, covers))}")
            if row["chords"] is not None and row["chords_bar"] is not None and row["chords"] < row["chords_bar"]:
                verdict["rejected"].append("chords differ")
            verdicts.append(row | verdict)
        passing = sorted((verdict for verdict in verdicts if not verdict["rejected"] and verdict.get("fit") is not None), key=lambda verdict: verdict["fit"])
        chosen = next((verdict for verdict in passing if not verdict["outside_90th"]), None)
        results.append({"take": name, "line": number, "text": generated["text"],
                        "copies": len(verdicts), "chosen": None if chosen is None else chosen["try"],
                        "generated_of_3": generated.get("chosen_of_3"), "generated_of_5": generated.get("chosen"),
                        "take_90th": generated["take_90th"], "tries": sorted(verdicts, key=lambda verdict: (bool(verdict["rejected"]), verdict.get("fit") or 999))})
    return results


def text(results: list[dict]) -> str:
    """Per line, as seams.txt: the chosen copy first beside the others, and what the generated tries did."""
    out = []
    for line in results:
        generated = f"generated tries: {'try ' + str(line['generated_of_3']) if line['generated_of_3'] else 'none'} of the first 3, " \
                    f"{'try ' + str(line['generated_of_5']) if line['generated_of_5'] else 'none'} of 5"
        head = f"{line['chosen']} chosen" if line["chosen"] else ("no copy passes" if line["copies"] else "no sung copy in the take")
        out.append(f"\n{line['take']} line {line['line']} \"{line['text']}\": {head}; {generated}")
        for verdict in line["tries"]:
            if "seams" not in verdict:
                out.append(f"    {verdict['try']} (cut {verdict['start']}-{verdict['end']} s): REJECTED {', '.join(verdict['rejected'])}")
                continue
            seams = "; ".join(f"seam {seam['at']}: color {seam['colour_db']} dB ({seam['colour_pct']}%), step {seam['loudness_beyond_db']:+} dB beyond the take's, "
                              f"click {seam['click']} ({seam['click_pct']}%)" for seam in verdict["seams"])
            seams += " | as laid in, clicks " + ", ".join(f"{seam['click']} ({seam['click_pct']}%)" for seam in verdict["seams_as_made"]) \
                + f"; fine-tune {'kept' if verdict['fine_tune']['kept'] else 'not kept (worse)'}, crossfades {verdict['fine_tune']['fades_ms']} ms"
            mark = "▶ " if verdict["try"] == line["chosen"] else "  "
            standing = f"REJECTED {', '.join(verdict['rejected'])}" if verdict["rejected"] else f"fit {verdict['fit']}"
            out.append(f"  {mark}{verdict['try']} (cut {verdict['start']}-{verdict['end']} s, moved {verdict['shift']} s, {verdict['distance']} s apart): {standing}"
                       f"{' (outside 90th: ' + ', '.join(verdict['outside_90th']) + ')' if verdict['outside_90th'] else ''}"
                       f" | chords {verdict['chords']} (bar {verdict['chords_bar']}, from {verdict['chords_bar_from']}), singer {verdict['singer']} ({verdict['singer_pct']}%), "
                       f"key {verdict['key']} ({verdict['key_pct']}%), flow {verdict['flow']} ({verdict['flow_pct']}%), drift {verdict['drift_ms']} ms | {seams}")
    with_copy = [line for line in results if line["copies"]]
    by_copy = sum(1 for line in results if line["chosen"])
    either = sum(1 for line in results if line["chosen"] or line["generated_of_3"])
    out.insert(0, f"Fix this line from the take's own singing: {len(with_copy)} of {len(results)} skipped lines have a sung copy in their take; a copy passes for "
                  f"{by_copy}. With a copy first and up to 3 generated tries after: {either} of {len(results)} (generated tries alone, the first 3: "
                  f"{sum(1 for line in results if line['generated_of_3'])}). Every number against the take's own {PERCENTILE}th percentile, as seams.txt.")
    return "\n".join(out)


if __name__ == "__main__":
    for run_folder in map(Path, sys.argv[1:]):
        results = run(run_folder)
        (run_folder / "own-copy.json").write_text(json.dumps(results, indent=1, default=float))
        written = text(results)
        (run_folder / "own-copy.txt").write_text(written + "\n")
        print(written)
