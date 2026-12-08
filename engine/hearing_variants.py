"""Each kept take heard every way being weighed, each through four copies that can't differ in what was sung (as made, 10 ms
later, 10 ms earlier, 0.5 dB quieter): for check_hearing_repeatable.py, run on the card with the engine's own Python,
the hearing exactly as the engine's (music_engine/hearing.py: Hearer.listen, then judged), only its decoding varied
(hearing.TRANSCRIBE_OPTIONS). check_hearing_repeatable.py's top has why and the bar.

    python hearing_variants.py <models folder> <in.json> <out.json> [ways, comma-separated] [label]
Every transcript is kept beside the output, in transcripts/ (2026-11-18: a check that hears keeps them, so
a later measure never waits on a run).
in: [{"take", "file", "lyrics", "language"}, with "copies": {copy: file} to hear those files instead (the voice
separated from each copy)]; out: per take, way (or `label`) and copy: every line's count and passes before the guard, the
guard's verdict, the share of the lyrics' words matched, the seconds it took, or the error."""
from __future__ import annotations

import json
import math
import sys
import time
from pathlib import Path

import numpy
import soundfile

from music_engine import hearing

# The ways weighed, as decoding options over the engine's own, and "overlapping windows" (overlapping, below); the joined
# hearing is two of these copies joined, in the summary.
WAYS = {"as now": {}, "one temperature": {"temperature": 0.0}, "overlapping windows": {}, "large-v3": {}}
# The larger recognizer weighed against the engine's (32 decoder layers to turbo's 4), as now otherwise.
LARGER_RECOGNISER = "large-v3"
SHIFT_SECONDS = 0.01
QUIETER_DB = 0.5
# Overlapping windows: each 30 s window heard on its own, the next starting 6 s before this one ends, so a line up to 6 s
# long is whole in at least one; each segment kept from the window whose middle part holds its middle (about 25% more
# decoding than one pass). The one-pass idea (2026-11-18): a line cut by a window's edge decodes differently.
WINDOW_SECONDS, OVERLAP_SECONDS = 30.0, 6.0


def overlapping(hearer: hearing.Hearer, file: str, lyrics: str, language: str) -> tuple[list[dict], dict, list[float]]:
    """The take heard in overlapping windows: its lines before the guard, the joined transcript, and where windows began."""
    with hearing.plain_torch_defaults():
        audio = hearing.mono_16k(Path(file))
        rate = hearing.SAMPLE_RATE
        length = len(audio) / rate
        hop = WINDOW_SECONDS - OVERLAP_SECONDS
        starts = [index * hop for index in range(max(1, math.ceil((length - OVERLAP_SECONDS) / hop)))]
        segments = []
        for index, start in enumerate(starts):
            end = min(length, start + WINDOW_SECONDS)
            heard = hearer._transcribe(audio[int(start * rate):int(end * rate)], language)
            middle = (0.0 if index == 0 else start + OVERLAP_SECONDS / 2, length if index == len(starts) - 1 else end - OVERLAP_SECONDS / 2)
            for segment in heard.get("segments", []):
                moved = {**segment, "start": segment["start"] + start, "end": segment["end"] + start,
                         "words": [{**word, "start": word["start"] + start, "end": word["end"] + start} for word in segment.get("words", [])]}
                if middle[0] <= (moved["start"] + moved["end"]) / 2 < middle[1]:
                    segments.append(moved)
    transcript = {"text": "".join(segment["text"] for segment in segments), "segments": segments}
    return hearing.lines_heard(lyrics, transcript), transcript, [round(start, 2) for start in starts]


def copies(file: Path, scratch: Path) -> dict[str, Path]:
    """The take as made, and three copies that sing exactly what it sang."""
    audio, rate = soundfile.read(str(file), dtype="float32", always_2d=True)
    shift = int(SHIFT_SECONDS * rate)
    made = {"as made": file,
            "10 ms later": numpy.concatenate([numpy.zeros((shift, audio.shape[1]), dtype="float32"), audio]),
            "10 ms earlier": audio[shift:],
            "0.5 dB quieter": audio * 10 ** (-QUIETER_DB / 20)}
    out = {}
    for name, value in made.items():
        if isinstance(value, Path):
            out[name] = value
            continue
        path = scratch / f"{file.stem} {name}.flac"
        soundfile.write(str(path), value, rate, format="FLAC", subtype="PCM_24")
        out[name] = path
    return out


def main(models: str, source: str, target: str, ways: str = "", label: str = "") -> None:
    chosen = [way for way in (ways.split(",") if ways else WAYS) if way]
    hearer = hearing.Hearer(Path(models), "nvidia", keep_loaded=True)
    larger = hearing.Hearer(Path(models), "nvidia", keep_loaded=True)  # its own model, loaded as LARGER_RECOGNISER
    scratch = Path(target).parent / "copies"
    scratch.mkdir(exist_ok=True)
    kept = Path(target).parent / "transcripts"
    kept.mkdir(exist_ok=True)
    engine_options, engine_recogniser = dict(hearing.TRANSCRIBE_OPTIONS), hearing.RECOGNISER
    results = []
    for take in json.loads(Path(source).read_text()):
        files = {copy: Path(path) for copy, path in take["copies"].items()} if take.get("copies") else copies(Path(take["file"]), scratch)
        for copy, path in files.items():
            for way in chosen:
                hearing.TRANSCRIBE_OPTIONS = {**engine_options, **WAYS[way]}
                hearing.RECOGNISER = LARGER_RECOGNISER if way == LARGER_RECOGNISER else engine_recogniser
                row = {"take": take["take"], "copy": copy, "way": label or way}
                started = time.monotonic()
                try:
                    if way == "overlapping windows":
                        heard, transcript, windows = overlapping(hearer, str(path), take["lyrics"], take["language"])
                    else:
                        heard, transcript = (larger if way == LARGER_RECOGNISER else hearer).listen(str(path), take["lyrics"], take["language"])
                        # Where each of the recognizer's windows began (a segment's seek, in its 10 ms frames): a window moves
                        # to where the last one's words ended, so a 10 ms change can move its edges (the
                        # question, 2026-11-18: do the lines that change sit near an edge?).
                        windows = sorted({round(segment["seek"] / 100, 2) for segment in transcript.get("segments", []) if "seek" in segment})
                    verdict = hearing.judged(heard, transcript, take["lyrics"], take["language"])
                    row |= {"lines": [{"text": line["text"], "sung": line["sung"], "passes": line["passes"]} for line in heard], "guard": verdict.mostly_unheard,
                            "little_singing": verdict.little_singing, "windows": windows, "matched": hearing.matched_share(take["lyrics"], transcript),
                            "phrases": hearing.matched_share(take["lyrics"], transcript, in_runs_of=hearing.PHRASE_WORDS),
                            "seconds": round(time.monotonic() - started, 2)}
                    (kept / f"{take['take']} {copy} {label or way}.json").write_text(json.dumps(transcript))
                except Exception as error:  # said in the results, the other copies still heard
                    row["failed"] = f"{type(error).__name__}: {error}"
                results.append(row)
    hearing.TRANSCRIBE_OPTIONS, hearing.RECOGNISER = engine_options, engine_recogniser
    Path(target).write_text(json.dumps(results))


if __name__ == "__main__":
    main(*sys.argv[1:6])
