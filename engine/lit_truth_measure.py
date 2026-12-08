"""Where each line of a whole song starts, measured without the timings under test (steps 2 and 4 of the lit-lyrics
check): check_lit_lyrics.py runs it on the card in the measurement environment (torch and
torchaudio 2.7.1, Demucs 4.0.1), never the engine's.

- The song's voice separated by Demucs (htdemucs; redo_truth_measure.voice), the whole song.
- (b) the MMS forced aligner over the whole song's words at once. wav2vec2 can't take a whole song in one pass, so its
  frame scores are computed in 30 s chunks overlapping 2 s either side and joined, then aligned in one go: no timing under
  test places a window. A star token between the lyrics' paragraphs takes up whatever else is sung.
- (a) the voice's own onset nearest each line's aligned start, within half a second (redo_truth_measure.onsets).
English, French, Spanish and German: the aligner's alphabet is romanised letters (accents dropped, as its tokenizer asks).

    python lit_truth_measure.py <in.json> <out.json>
in: [{"take", "file", "lyrics"}]; out: the same with "starts": [{"aligner": s, "onset": s or null} or null per sung line,
in order], or "failed"."""
from __future__ import annotations

import json
import sys
import traceback
import unicodedata

import numpy
import soundfile
import torch

from redo_truth_measure import NEAREST_SECONDS, alignable, onsets, voice

CHUNK_SECONDS, OVERLAP_SECONDS = 30.0, 2.0


def paragraphs(lyrics: str) -> list[list[str]]:
    """The lyrics' sung lines in paragraphs (blank lines between), section names left out, as the hearing counts lines."""
    found: list[list[str]] = [[]]
    for raw in lyrics.splitlines():
        line = raw.strip()
        if not line:
            if found[-1]:
                found.append([])
        elif not line.startswith("["):  # as lyrics_heard.sung_lines counts them
            found[-1].append(line)
    return [paragraph for paragraph in found if paragraph]


def plain(text: str) -> str:
    """Accents dropped, so French, Spanish and German words fit the aligner's letters."""
    return "".join(character for character in unicodedata.normalize("NFKD", text) if not unicodedata.combining(character))


def emission(model, vocals: numpy.ndarray, device: str) -> tuple[torch.Tensor, float]:
    """The aligner's frame scores for the whole song, chunk by chunk, and the seconds each frame stands for."""
    rate = 16_000
    step, overlap = int((CHUNK_SECONDS - 2 * OVERLAP_SECONDS) * rate), int(OVERLAP_SECONDS * rate)
    parts, seconds_a_frame = [], None
    for start in range(0, len(vocals), step):
        first, last = max(0, start - overlap), min(len(vocals), start + step + overlap)
        with torch.inference_mode():
            scores, _ = model(torch.from_numpy(vocals[first:last].copy())[None].to(device))
        per_frame = (last - first) / scores.shape[1] / rate
        seconds_a_frame = seconds_a_frame or per_frame
        keep_from = int(round((start - first) / rate / per_frame))
        keep_to = keep_from + int(round(min(step, len(vocals) - start) / rate / per_frame))
        parts.append(scores[0, keep_from:keep_to].cpu())
    return torch.cat(parts), seconds_a_frame


def starts(vocals: numpy.ndarray, lyrics: str, model, bundle, device: str) -> list[dict | None]:
    tokenizer, aligner = bundle.get_tokenizer(), bundle.get_aligner()
    scores, seconds_a_frame = emission(model, vocals, device)
    transcript, first_word = ["*"], []
    for paragraph in paragraphs(lyrics):
        for line in paragraph:
            words = alignable(plain(line))
            first_word.append(len(transcript) if words else None)
            transcript += words
        transcript.append("*")
    spans = aligner(scores, tokenizer(transcript))
    rises = onsets(vocals)
    found = []
    for index in first_word:
        if index is None:
            found.append(None)
            continue
        aligned = spans[index][0].start * seconds_a_frame
        near = min(rises, key=lambda rise: abs(rise - aligned), default=None)
        found.append({"aligner": round(aligned, 3), "onset": round(near, 3) if near is not None and abs(near - aligned) <= NEAREST_SECONDS else None})
    return found


def main(source: str, target: str) -> None:
    import torchaudio
    from demucs.pretrained import get_model

    device = "cuda" if torch.cuda.is_available() else "cpu"
    separator = get_model("htdemucs").to(device).eval()
    bundle = torchaudio.pipelines.MMS_FA
    model = bundle.get_model().to(device).eval()  # with the star token
    takes = json.loads(open(source).read())
    for take in takes:
        try:
            vocals, _ = voice(take["file"], 0.0, soundfile.info(take["file"]).duration, separator, device)
            take["starts"] = starts(vocals, take["lyrics"], model, bundle, device)
        except Exception as error:  # one song's failure is said, the rest still measured
            take["failed"] = f"{type(error).__name__}: {error}\n{traceback.format_exc()[-1500:]}"
    open(target, "w").write(json.dumps(takes))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
