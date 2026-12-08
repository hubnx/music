"""Whether a redone part (the engine's redo_part, ACE-Step's repaint) changed only that part and sang
its words: the audio inside and outside the stretch against the original, its loudness, and Whisper's
words in it. Run by check_on_modal.py (--redo, --redo-lines), with the engine's own Python, where the
recognizer is installed:
    python check_redo.py '<redos as JSON>' [<the models folder, where the recognizer's weights are>]
Each redo: {"original", "redo", "start", "end", "language", "words": the stretch's lyrics}, and for a
line with a word changed "old_word" and "new_word". Prints one JSON array."""
import json
import re
import sys

import numpy
import soundfile
import torch
import torchaudio
import whisper

WORD = re.compile(r"[\w']+")
# Chinese, Japanese and Korean: compared by character, as they have no spaces between words, and
# heard without the song's language tag, which can be another (a Chinese verse in a song tagged en,
# heard as English, read as 7% of the words: review, 2026-11-04).
CJK = re.compile(r"[぀-ヿ㐀-鿿가-힯]")
SPACED = ("en", "es", "fr", "de", "it", "pt")
EDGE_SECONDS = 1.5  # ACE-Step blends the stretch's edges over about 0.4 s; this leaves room


def rms(samples: numpy.ndarray) -> float:
    return float(numpy.sqrt(numpy.mean(samples ** 2))) if samples.size else 0.0


def main() -> None:
    model = whisper.load_model("large-v3-turbo", download_root=sys.argv[2] if len(sys.argv) > 2 else None)
    report = []
    for redo in json.loads(sys.argv[1]):
        original, rate = soundfile.read(redo["original"], dtype="float32", always_2d=True)
        made, _ = soundfile.read(redo["redo"], dtype="float32", always_2d=True)
        frames = min(len(original), len(made))
        difference = (original[:frames] - made[:frames]).mean(axis=1)
        start, end = int(redo["start"] * rate), int(redo["end"] * rate)
        edge = int(EDGE_SECONDS * rate)
        outside = numpy.concatenate([difference[:max(start - edge, 0)], difference[end + edge:]])
        inside = difference[start:end]
        level = rms(original[:frames].mean(axis=1))
        level_inside = rms(original[start:end].mean(axis=1))
        stretch = torch.from_numpy(made[start:end].mean(axis=1))
        audio = torchaudio.functional.resample(stretch, rate, whisper.audio.SAMPLE_RATE).numpy()
        by_character = bool(CJK.search(redo["words"]))
        heard = whisper.transcribe(model, audio, language=None if by_character else redo["language"])["text"] \
            if by_character or redo["language"] in SPACED else ""
        if by_character:
            wanted, found = set(CJK.findall(redo["words"])), set(CJK.findall(heard))
        else:
            wanted = {word.lower() for word in WORD.findall(redo["words"])}
            found = {word.lower() for word in WORD.findall(heard)}
        entry = {"redo": redo["redo"].rsplit("/", 1)[-1], "seconds": [redo["start"], redo["end"]],
                 "same_length": len(original) == len(made),
                 "change_outside": round(rms(outside) / level, 3) if level else None,
                 "change_inside": round(rms(inside) / level, 3) if level else None,
                 # The redone stretch's loudness against the original's there: 1.0 is as loud.
                 "loudness_inside": round(rms(made[start:end].mean(axis=1)) / level_inside, 3) if level_inside else None,
                 "words_heard": round(len(wanted & found) / len(wanted), 2) if wanted and heard else None,
                 "heard": heard[:200]}
        if "new_word" in redo and not by_character:
            entry["new_word_heard"] = redo["new_word"].lower() in found
            entry["old_word_heard"] = redo["old_word"].lower() in found
        report.append(entry)
    print(json.dumps(report))


if __name__ == "__main__":
    main()
