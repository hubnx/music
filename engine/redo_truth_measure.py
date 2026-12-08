"""Where each line of a part really starts, measured without the two timings under test:
check_redo_truth.py runs it on the card, in its own environment (torch and
torchaudio 2.7.1, where torchaudio's MMS aligner is as documented, and Demucs 4.0.1), never the engine's.

For each take and part: the part's stretch and a margin either side, its voice separated by Demucs (htdemucs; MIT),
then two estimates of each line's start:
- (b) the MMS forced aligner (torchaudio.pipelines.MMS_FA), told the whole part's words over the whole part's voice,
  a star token either side taking up whatever is sung in the margins: each line's first word's start;
- (a) the voice's own onset: where its energy rises out of a pause of at least 0.15 s, the onset nearest (b)'s start
  within half a second, else none.
English only: the aligner's alphabet is romanised letters, and the songs here are written in English.

    python redo_truth_measure.py <in.json> <out.json>
in: [{"take", "file", "start", "end", "lines": [[number, text], ...]}]; out: the same with "starts": {number: {"aligner": s,
"onset": s}} (seconds in the take), or "failed"."""
from __future__ import annotations

import json
import re
import sys
import traceback

import numpy
import soundfile
import torch
import torchaudio

MARGIN_SECONDS = 1.0  # either side of the part's stretch, for the aligner's star token to take up the neighbors
CONTEXT_SECONDS = 5.0  # either side again, so Demucs hears the music around the stretch
PAUSE_SECONDS = 0.15  # a pause the voice's onset rises out of
QUIET_DB = 30.0  # below the stretch's loud voice (its 95th percentile) by this much is a pause
NEAREST_SECONDS = 0.5  # (a) is the onset within this of (b)'s start
HOP_SECONDS = 0.01


def alignable(text: str) -> list[str]:
    """A line's words in the aligner's alphabet: lower-case letters and the apostrophe; other characters dropped."""
    return [word for word in (re.sub(r"[^a-z']", "", raw) for raw in text.lower().replace("’", "'").replace("‘", "'").split()) if word.strip("'")]


def voice(file: str, start: float, end: float, separator, device: str) -> tuple[numpy.ndarray, float]:
    """The voice of the take from start to end (seconds), mono at 16 kHz, and the time its first sample is at."""
    audio, rate = soundfile.read(file, dtype="float32", always_2d=True)
    first = max(0.0, start - CONTEXT_SECONDS)
    last = min(len(audio) / rate, end + CONTEXT_SECONDS)
    clip = torch.from_numpy(audio[int(first * rate):int(last * rate)].T.copy())
    if clip.shape[0] == 1:
        clip = clip.repeat(2, 1)
    clip = torchaudio.functional.resample(clip, rate, separator.samplerate)
    from demucs.apply import apply_model

    with torch.inference_mode():
        stems = apply_model(separator, clip[None].to(device), device=device, split=True, overlap=0.25, progress=False)[0]
    vocals = stems[separator.sources.index("vocals")].mean(dim=0, keepdim=True).cpu()
    vocals = torchaudio.functional.resample(vocals, separator.samplerate, 16_000)[0].numpy()
    cut = int((start - first) * 16_000), int((end - first) * 16_000)
    return vocals[max(0, cut[0]):cut[1]], start


def onsets(vocals: numpy.ndarray) -> list[float]:
    """Where the voice rises out of a pause, in seconds from the clip's start."""
    hop, window = int(HOP_SECONDS * 16_000), int(0.025 * 16_000)
    frames = [vocals[at:at + window] for at in range(0, max(0, len(vocals) - window), hop)]
    if not frames:
        return []
    level = numpy.array([10 * numpy.log10(float(numpy.mean(frame ** 2)) + 1e-12) for frame in frames])
    active = level > numpy.percentile(level, 95) - QUIET_DB
    pause = int(PAUSE_SECONDS / HOP_SECONDS)
    return [index * HOP_SECONDS for index in range(pause, len(active)) if active[index] and not active[index - pause:index].any()]


def align(vocals: numpy.ndarray, lines: list[list], model, bundle, device: str) -> dict[int, float]:
    """Each line's first word's start, in seconds from the clip's start: the whole part's words aligned at once."""
    tokenizer, aligner = bundle.get_tokenizer(), bundle.get_aligner()
    words, first_word = [], {}
    for number, text in lines:
        line_words = alignable(text)
        if line_words:
            first_word[number] = len(words) + 1  # after the leading star
            words += line_words
    transcript = ["*"] + words + ["*"]
    with torch.inference_mode():
        emission, _ = model(torch.from_numpy(vocals)[None].to(device))
        spans = aligner(emission[0], tokenizer(transcript))
    seconds_a_frame = len(vocals) / emission.shape[1] / bundle.sample_rate
    return {number: round(spans[index][0].start * seconds_a_frame, 3) for number, index in first_word.items()}


def main(source: str, target: str) -> None:
    device = "cuda" if torch.cuda.is_available() else "cpu"
    from demucs.pretrained import get_model

    separator = get_model("htdemucs").to(device).eval()
    bundle = torchaudio.pipelines.MMS_FA
    model = bundle.get_model().to(device).eval()  # with the star token
    parts = json.loads(open(source).read())
    for part in parts:
        try:
            start, end = part["start"] - MARGIN_SECONDS, part["end"] + MARGIN_SECONDS
            vocals, at = voice(part["file"], max(0.0, start), end, separator, device)
            found = align(vocals, part["lines"], model, bundle, device)
            rises = onsets(vocals)
            starts = {}
            for number, aligned in found.items():
                near = min(rises, key=lambda rise: abs(rise - aligned), default=None)
                starts[number] = {"aligner": round(at + aligned, 3),
                                  "onset": round(at + near, 3) if near is not None and abs(near - aligned) <= NEAREST_SECONDS else None}
            part["starts"] = starts
        except Exception as error:  # one part's failure is said, and the rest still measured
            part["failed"] = f"{type(error).__name__}: {error}\n{traceback.format_exc()[-2000:]}"
    open(target, "w").write(json.dumps(parts, indent=1))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
