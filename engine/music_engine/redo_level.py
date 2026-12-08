"""A redone stretch's loudness matched to the take it was made from, at its edges. ACE-Step's crossfades keep
the sound's color across a splice, but a redone part's level landed a median 3 dB off the original's at
its edges, up to 18 dB: the patch a listener hears.
The level just inside each edge is set to the original's there, the correction sliding from one
edge's to the other's across the stretch, so the redo keeps its own rise and fall inside."""
import logging
import os
from pathlib import Path

log = logging.getLogger("music_engine")

EDGE_SECONDS = 1.5  # the level judged just inside each edge
GUARD_SECONDS = 0.1  # left out at the edge itself, where ACE-Step crossfades
RAMP_SECONDS = 0.25  # the correction eased in from each edge, so the kept side meets it without a click
LARGEST_DB = 12.0  # no more correction than this either way: beyond it the redo is a different idea, not a level
SHORTEST_JUDGED = 0.2  # seconds of sound needed to judge an edge's level
SILENT = 1e-4  # a level below this (-80 dB) is silence, which nothing is matched to
KEPT_SIDE = 1.0  # an edge this close to the song's start or end has no kept side to match


def match_redo_level(source: Path, redone: Path, start: float, end: float) -> tuple[float, float] | None:
    """Matches the redone take's stretch in place; returns the corrections at its start and end edges in dB,
    or None when there was nothing to match against or nothing to change."""
    import numpy as np
    import soundfile

    original, rate = soundfile.read(source, dtype="float32", always_2d=True)
    audio, redone_rate = soundfile.read(redone, dtype="float32", always_2d=True)
    if redone_rate != rate:
        raise ValueError(f"the redone take is at {redone_rate} Hz, its source at {rate}")
    length = min(len(original), len(audio)) / rate

    def level(samples, first: float, last: float) -> float | None:
        piece = samples[int(first * rate):int(last * rate)].mean(axis=1)
        if last - first < SHORTEST_JUDGED or not piece.size:
            return None
        rms = float(np.sqrt(np.mean(np.square(piece))))
        return None if rms < SILENT else 20 * np.log10(rms)

    def correction(first: float, last: float) -> float | None:
        was, made = level(original, first, last), level(audio, first, last)
        return None if was is None or made is None else float(np.clip(was - made, -LARGEST_DB, LARGEST_DB))

    at_start = correction(start + GUARD_SECONDS, min(end - GUARD_SECONDS, start + EDGE_SECONDS)) if start >= KEPT_SIDE else None
    at_end = correction(max(start + GUARD_SECONDS, end - EDGE_SECONDS), end - GUARD_SECONDS) if end <= length - KEPT_SIDE else None
    if at_start is None and at_end is None:
        return None
    at_start = at_end if at_start is None else at_start
    at_end = at_start if at_end is None else at_end
    if abs(at_start) < 0.1 and abs(at_end) < 0.1:
        return None
    first, last = int(start * rate), min(len(audio), int(end * rate))
    seconds = np.arange(first, last, dtype=np.float64) / rate
    across = (seconds - start) / max(end - start, 1e-6)
    eased = np.minimum(np.clip((seconds - start) / RAMP_SECONDS, 0, 1), np.clip((end - seconds) / RAMP_SECONDS, 0, 1))
    gain = 10 ** ((at_start + (at_end - at_start) * across) * eased / 20)
    audio[first:last] *= gain.astype(np.float32)[:, None]
    np.clip(audio, -1.0, 1.0, out=audio)
    # Written beside it and moved into place, so a failed write never leaves half a song.
    written = redone.with_name(f".matching-{redone.name}")
    soundfile.write(written, audio, rate, subtype=soundfile.info(redone).subtype, format="FLAC")
    os.replace(written, redone)
    log.info("redo_level_matched start=%+.1f dB end=%+.1f dB", at_start, at_end)
    return round(at_start, 2), round(at_end, 2)
