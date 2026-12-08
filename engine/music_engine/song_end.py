"""How a song ends. ACE-Step stops at the length asked for, often mid-phrase and at full volume (the
laptop test, 2026-11-04: "when music fades out the music abruptly ends"), so a song still loud
at its last moment fades out over its last seconds; one already quiet there is left as it is."""
import logging
import os
from pathlib import Path

log = logging.getLogger("music_engine")

FADE_SECONDS = 3.0
TAIL_SECONDS = 0.25  # the end judged
STILL_LOUD = 0.25  # the end's loudness against the whole song's, at or above which it hasn't ended


def fade_out_ending(path: Path) -> bool:
    """Fades the song's file in place when it ends loud; True when it did."""
    import numpy as np
    import soundfile

    audio, rate = soundfile.read(path, dtype="float32", always_2d=True)
    tail, fade = int(TAIL_SECONDS * rate), min(int(FADE_SECONDS * rate), len(audio))
    if len(audio) <= tail:
        return False
    whole = float(np.sqrt(np.mean(np.square(audio))))
    end = float(np.sqrt(np.mean(np.square(audio[-tail:]))))
    if whole == 0 or end < STILL_LOUD * whole:
        return False
    audio[-fade:] *= (np.cos(np.linspace(0, np.pi / 2, fade, dtype=np.float32)) ** 2)[:, None]
    # Written beside it and moved into place, so a failed write never leaves half a song.
    written = path.with_name(f".fading-{path.name}")
    soundfile.write(written, audio, rate, subtype=soundfile.info(path).subtype, format="FLAC")
    os.replace(written, path)
    log.info("song_faded_out %.1f s", fade / rate)
    return True
