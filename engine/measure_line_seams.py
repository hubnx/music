"""Whether a Fix this line candidate would be heard as a patch, measured instead of heard (the feature's bar: the
patch must not be heard). Run on this Mac on a seams run that check_line_seams.py kept on a card:

    UV_CACHE_DIR=local/uv-cache UV_PYTHON_INSTALL_DIR=local/python local/tools/uv run --no-project \\
      --python 3.12 --with numpy --with soundfile python engine/measure_line_seams.py local/engine-check/<card>-line-seams

Each try is judged against its own take, every number set beside what the take itself does: the take's 90th percentile
is the line a seam must stay inside.

Rejected outright:
- **not heard**: the line isn't heard in the try;
- **a neighbor lost**: one of the two lines before it or the two after was heard in the take and isn't in the try;
- **a click**: the sound's change frame to frame at a seam above anything in the whole take;
- **the beat moved**: the drums inside the stretch more than 20 ms from the take's own.

Ranked, the rest:
- **color**: how much the spectrum's shape changes across each seam (check_redo_splices.py's jump);
- **loudness**: the step across each seam, beyond the take's own step at that moment;
- **singer**: the voice band's cepstrum over the stretch against the nearest sung line each side, a stand-in for a
  voice embedding (measured on the whole mix, not the voice alone): a different-sounding singer moves it;
- **key**: the stretch's pitch classes against the same lines;
- **flow**: where the line's singing starts against the song's beat.

Writes seams.json and seams.txt into the run's folder: per line, every try's numbers, the chosen one first, and the
lines no try could fix. `--cut <file> <window> <from> <to>` cuts a try's window on the card (check_line_seams.py).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy
import soundfile

from music_engine.line_seams import PERCENTILE, fine_tune, judge, mono, take_spread


def cut(source: str, window: str, first: str, last: str) -> None:
    """A try's window, from `first` to `last` seconds, as FLAC (run on the card by check_line_seams.py)."""
    info = soundfile.info(source)
    start, stop = int(float(first) * info.samplerate), int(float(last) * info.samplerate)
    samples, rate = soundfile.read(source, start=start, stop=stop, dtype="float32", always_2d=True)
    soundfile.write(window, samples, rate, format="FLAC", subtype=info.subtype)


def measure(folder: Path) -> list[dict]:
    song = json.loads((folder / "song.json").read_text())
    takes = {take["take"]: take for take in json.loads((folder / "takes.json").read_text())}
    tries = [row for row in json.loads((folder / "tries.json").read_text()) if row.get("window") and row.get("heard")]
    results = []
    for name, take in takes.items():
        original_file = folder / f"{name}.flac"
        original, rate = mono(original_file)
        stereo, _ = soundfile.read(str(original_file), dtype="float32", always_2d=True)
        spread = take_spread(original, rate, take["times"], take["heard"], song["bpm"])
        for index in sorted({row["line"] for row in tries if row["take"] == name}):
            mine = [row for row in tries if row["take"] == name and row["line"] == index]
            verdicts = []
            for row in mine:
                window, _ = soundfile.read(str(folder / row["window"]), dtype="float32", always_2d=True)
                source = stereo.copy()  # the try as the engine made it: the take with the try's window in place
                first = int(row["window_start"] * rate)
                source[first:first + len(window)] = window[:len(source) - first]
                tuned = fine_tune(stereo, source, rate, row["start"], row["end"], original_file, folder / "fine-tuning")
                verdicts.append(judge(row, take, original, source.mean(axis=1), tuned, rate, spread, song["bpm"]))
            passing = sorted((verdict for verdict in verdicts if not verdict["rejected"] and verdict["fit"] is not None), key=lambda verdict: verdict["fit"])
            chosen = next((verdict for verdict in passing if not verdict["outside_90th"]), None)
            chosen_of_3 = next((verdict for verdict in passing if not verdict["outside_90th"] and verdict["try"] <= 3), None)
            results.append({"take": name, "line": index + 1, "text": mine[0]["text"], "start": mine[0]["start"], "end": mine[0]["end"],
                            "chosen": None if chosen is None else chosen["try"],
                            "chosen_of_3": None if chosen_of_3 is None else chosen_of_3["try"],
                            "take_90th": {"colour_db": round(float(numpy.percentile(spread["jumps"], PERCENTILE)), 2),
                                          "loudness_step_db": round(float(numpy.percentile(spread["steps"], PERCENTILE)), 2),
                                          "click": round(float(numpy.percentile(spread["clicks"], PERCENTILE)) / spread["biggest_change"], 2),
                                          "singer": round(float(numpy.percentile(spread["voice_moves"], PERCENTILE)), 3) if spread["voice_moves"] else None,
                                          "key": round(float(numpy.percentile(spread["key_moves"], PERCENTILE)), 3) if spread["key_moves"] else None,
                                          "flow": round(float(numpy.percentile(spread["flows"], PERCENTILE)), 3) if spread["flows"] else None},
                            "tries": sorted(verdicts, key=lambda verdict: (bool(verdict["rejected"]), verdict["fit"] if verdict["fit"] is not None else 999))})
    return results


def text(results: list[dict]) -> str:
    """Per line, the chosen try first beside the others; then the lines no try fixed naturally."""
    out = []
    for line in results:
        out.append(f"\n{line['take']} line {line['line']} \"{line['text']}\" ({line['start']}-{line['end']} s): "
                   + (f"try {line['chosen']} chosen" if line["chosen"] else "no try passes: fails honestly")
                   + ("" if line["chosen"] == line["chosen_of_3"] else f" (of the first 3 tries: {'try ' + str(line['chosen_of_3']) if line['chosen_of_3'] else 'none'})"))
        out.append(f"  the take's own 90th: color {line['take_90th']['colour_db']} dB, loudness step {line['take_90th']['loudness_step_db']} dB, click {line['take_90th']['click']}, "
                   f"singer {line['take_90th']['singer']}, key {line['take_90th']['key']}, flow {line['take_90th']['flow']} of a beat")
        for verdict in line["tries"]:
            seams = "; ".join(f"seam {seam['at']}: color {seam['colour_db']} dB ({seam['colour_pct']}%), step {seam['loudness_step_db']} dB "
                              f"({seam['loudness_beyond_db']:+} beyond the take's), click {seam['click']} ({seam['click_pct']}%)" for seam in verdict["seams"])
            seams += " | as made, clicks " + ", ".join(f"{seam['click']} ({seam['click_pct']}%)" for seam in verdict["seams_as_made"]) \
                + f"; fine-tune {'kept' if verdict['fine_tune']['kept'] else 'not kept (worse)'}, crossfades {verdict['fine_tune']['fades_ms']} ms"
            mark = "▶ " if verdict["try"] == line["chosen"] else "  "
            standing = f"REJECTED {', '.join(verdict['rejected'])}" if verdict["rejected"] else f"fit {verdict['fit']}"
            out.append(f"  {mark}try {verdict['try']}: {standing}"
                       f"{' (outside 90th: ' + ', '.join(verdict['outside_90th']) + ')' if verdict['outside_90th'] else ''}"
                       f" | singer {verdict['singer']} ({verdict['singer_pct']}%), key {verdict['key']} ({verdict['key_pct']}%), flow {verdict['flow']} ({verdict['flow_pct']}%),"
                       f" drift {verdict['drift_ms']} ms, kick kept {None if verdict['kick_kept'] is None else round(verdict['kick_kept'], 2)} | {seams}")
    fixed = sum(1 for line in results if line["chosen"])
    fixed_of_3 = sum(1 for line in results if line["chosen_of_3"])
    # No f-string inside another with the same quotes: the card's engine runs Python 3.11, which refuses them.
    unfixed = ", ".join(f"{line['take']} line {line['line']}" for line in results if not line["chosen"]) or "none"
    out.insert(0, f"Fix this line's seams: {fixed_of_3} of {len(results)} skipped lines have, in the first 3 tries (what the app runs), a try that passes every "
                  f"rejection and sits inside the take's own 90th percentile on every measure; {fixed} in all 5. The rest fail honestly ({unfixed}).")
    return "\n".join(out)


if __name__ == "__main__":
    if sys.argv[1:2] == ["--cut"]:
        cut(*sys.argv[2:6])
        sys.exit(0)
    for run in sys.argv[1:]:
        run_folder = Path(run)
        results = measure(run_folder)
        (run_folder / "seams.json").write_text(json.dumps(results, indent=1))
        written = text(results)
        (run_folder / "seams.txt").write_text(written + "\n")
        print(written)
