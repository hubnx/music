"""Audio helpers the rented-card checks share (check_restyle.py, check_making.py)."""
from __future__ import annotations

from pathlib import Path


def ogg(file: Path, into: Path) -> None:
    """The take as Ogg Vorbis, small enough to send back, written a second at a time: libsndfile's Ogg
    encoder crashes the whole process on a single write of more than about a minute (exit 139, 2026-11-12)."""
    import soundfile

    samples, rate = soundfile.read(str(file), dtype="float32", always_2d=True)
    with soundfile.SoundFile(str(into), "w", rate, samples.shape[1], format="OGG", subtype="VORBIS") as out:
        for start in range(0, len(samples), rate):
            out.write(samples[start:start + rate])
