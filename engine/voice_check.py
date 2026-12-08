"""Whether there is a voice where the hearing placed a line: the false-hearing test that doesn't lean on the hearing.
Each take's voice separated by Demucs (redo_truth_measure.voice), then for
each place given, the share of its 10 ms frames where the voice is within 30 dB of the take's loud voice (its 95th
percentile). check_hearing_repeatable.py runs it on the card, in the measurement environment, never the engine's.

    python voice_check.py <in.json> <out.json>
in: [{"take", "file", "places": [[start, end], ...]}]; out: per take, each place's voiced share, or "failed"."""
from __future__ import annotations

import json
import sys
import traceback

import numpy
import soundfile
import torch

from redo_truth_measure import HOP_SECONDS, QUIET_DB, voice


def voiced_shares(vocals: numpy.ndarray, places: list[list[float]]) -> list[float]:
    hop, window = int(HOP_SECONDS * 16_000), int(0.025 * 16_000)
    level = numpy.array([10 * numpy.log10(float(numpy.mean(vocals[at:at + window] ** 2)) + 1e-12)
                         for at in range(0, max(0, len(vocals) - window), hop)])
    if not len(level):
        return [0.0 for _ in places]
    voiced = level > numpy.percentile(level, 95) - QUIET_DB
    shares = []
    for start, end in places:
        frames = voiced[int(start / HOP_SECONDS):max(int(start / HOP_SECONDS) + 1, int(end / HOP_SECONDS))]
        shares.append(round(float(frames.mean()), 3) if len(frames) else 0.0)
    return shares


def main(source: str, target: str) -> None:
    device = "cuda" if torch.cuda.is_available() else "cpu"
    from demucs.pretrained import get_model

    separator = get_model("htdemucs").to(device).eval()
    takes = json.loads(open(source).read())
    for take in takes:
        try:
            length = soundfile.info(take["file"]).duration
            vocals, _ = voice(take["file"], 0.0, length, separator, device)
            take["shares"] = voiced_shares(vocals, take["places"])
        except Exception as error:  # one take's failure is said, the rest still checked
            take["failed"] = f"{type(error).__name__}: {error}\n{traceback.format_exc()[-1500:]}"
    open(target, "w").write(json.dumps(takes))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
