"""A stand-in recognizer (mlx-whisper's shape): its words are the lyrics of the song the stand-in
ACE-Step made last (first made, first heard), each line a segment with word times, so the engine's
hearing can be checked without a card. STAND_IN_SKIP_LINE=<n> leaves the nth sung line out, as a real
take skips one; a list (2,3) leaves out each, and "all" every line, as a take without singing (with
STAND_IN_SKIP_ONCE=1, only in the first take heard, so another sings more, as the best take first
offers); STAND_IN_REPEAT_LINES=<n> sings the last n lines once more at the end, as a real take sings
its chorus again; STAND_IN_FAIL_HEARING=1 fails, as a missing recognizer would."""
import os

from acestep._stand_in import LYRICS_MADE, flag, record


def transcribe(audio, path_or_hf_repo=None, language=None, word_timestamps=True, condition_on_previous_text=False, **options):
    record("transcribe", backend="mlx_whisper", language=language, seconds=round(len(audio) / 16000, 1), weights=path_or_hf_repo)
    if flag("STAND_IN_FAIL_HEARING"):
        raise RuntimeError("stand-in: no recognizer")
    return transcript_of(LYRICS_MADE.pop(0) if LYRICS_MADE else "")


HEARD = [0]  # takes heard so far in this engine


def transcript_of(lyrics: str) -> dict:
    lines = [line.strip() for line in lyrics.split("\n") if line.strip() and not line.strip().startswith("[")]
    HEARD[0] += 1
    asked = os.environ.get("STAND_IN_SKIP_LINE", "") if HEARD[0] == 1 or not flag("STAND_IN_SKIP_ONCE") else ""
    skip = set(range(1, len(lines) + 1)) if asked == "all" else {int(number) for number in asked.split(",") if number}
    repeat = int(os.environ.get("STAND_IN_REPEAT_LINES", "0")) if len(skip) < len(lines) else 0
    sung = [line for number, line in enumerate(lines, start=1) if number not in skip]
    sung += lines[len(lines) - repeat:] if repeat else []
    at, segments = 5.0, []
    for line in sung:
        words = []
        for word in line.split():
            words.append({"word": f" {word}", "start": round(at, 2), "end": round(at + 0.4, 2), "probability": 0.9})
            at += 0.5
        segments.append({"start": words[0]["start"], "end": words[-1]["end"], "text": f" {line}", "words": words})
        at += 1.0
    return {"text": " ".join(sung), "segments": segments}
