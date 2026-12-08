"""How close the engine's lyric line times are to where an independent listener hears each line:
Whisper's word times on the same songs. Run by check_on_modal.py --line-timing, with the engine's own
Python, after the check's songs are made:   python check_line_timing.py '<songs as JSON>'
Each song: {"file", "language", "lines": [{"text", "start", "end"}]}. Prints one JSON object."""
import json
import re
import statistics
import sys

import soundfile
import torch
import torchaudio
import whisper

WORD = re.compile(r"[\w']+")


def words_of(text: str) -> list[str]:
    return [word.lower().strip("'") for word in WORD.findall(text)]


def heard_starts(model, song: dict) -> list[tuple[str, float]]:
    # Read here, not by Whisper, which calls the ffmpeg program the check's machine doesn't have.
    samples, rate = soundfile.read(song["file"], dtype="float32", always_2d=True)
    mono = torchaudio.functional.resample(torch.from_numpy(samples.mean(axis=1)), rate, whisper.audio.SAMPLE_RATE)
    result = model.transcribe(mono.numpy(), language=song["language"], word_timestamps=True)
    return [(word, piece["start"]) for segment in result["segments"] for piece in segment.get("words", [])
            for word in words_of(piece["word"])[:1]]


def line_errors(lines: list[dict], heard: list[tuple[str, float]]) -> list[float]:
    """For each timed line, the first heard word that starts it (its first two words, in order, after
    the last line found): the engine's start minus the listener's."""
    errors, position = [], 0
    for line in lines:
        first = words_of(line["text"])[:2]
        if line["start"] is None or not first:
            continue
        for index in range(position, len(heard) - len(first) + 1):
            if [word for word, _ in heard[index:index + len(first)]] == first:
                errors.append(round(line["start"] - heard[index][1], 2))
                position = index + 1
                break
    return errors


def main() -> None:
    model = whisper.load_model("large-v3-turbo")
    report = []
    for song in json.loads(sys.argv[1]):
        if song["language"] not in ("en", "es", "fr", "de", "it", "pt"):
            continue  # words to match need spaces between them
        errors = line_errors(song["lines"], heard_starts(model, song))
        off = [abs(error) for error in errors]
        report.append({"file": song["file"].rsplit("/", 1)[-1], "timed": sum(line["start"] is not None for line in song["lines"]),
                       "lines": len(song["lines"]), "matched": len(errors),
                       "median_off_seconds": round(statistics.median(off), 2) if off else None,
                       "within_1s": round(sum(value <= 1 for value in off) / len(off), 2) if off else None,
                       "within_2s": round(sum(value <= 2 for value in off) / len(off), 2) if off else None,
                       "errors": errors})
    print(json.dumps(report))


if __name__ == "__main__":
    main()
