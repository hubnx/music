"""A song's progress, paced by time. ACE-Step reports the music in uneven steps and says nothing while
it decodes it into sound (13 s of a song's 73 on an M3 Pro, the bar still), so the bar moves by the
clock, against how long this computer took per second of song last time, and jumps only where ACE-Step
says a stage has ended (the laptop test, 2026-11-04: "the progress moving could be smoother")."""
import threading
import time
from typing import Callable

# Each stage's share of the bar, in order: the music, then decoding it into sound.
STAGES = {"music": (0.0, 0.75), "decoding": (0.75, 0.98)}
TICK_SECONDS = 0.5
NEVER_PAST = 0.95  # of a stage until it ends: a slow song waits near the end rather than overshoots
# Seconds per second of song before this computer has made one: an M3 Pro's, from the laptop test
# (music 21.7 s and decoding 13.3 s of a 171 s song); faster computers catch up after their first song.
FIRST_RATES = {"music": 0.13, "decoding": 0.08}


class Pace:
    """One song's bar: enter() each stage as ACE-Step reaches it; a ticker reports in between."""

    def __init__(self, length_seconds: float, rates: dict[str, float], report: Callable[[float], None]):
        self._expected = {stage: rates.get(stage, FIRST_RATES[stage]) * length_seconds for stage in STAGES}
        self._report = report
        self._lock = threading.Lock()
        self._stage: str | None = None
        self._entered = 0.0
        self._finished = False
        self.took: dict[str, float] = {}  # each finished stage's seconds, for the next song's rates
        self._stop = threading.Event()
        self._ticker = threading.Thread(target=self._tick, name="pace", daemon=True)

    def __enter__(self) -> "Pace":
        self._ticker.start()
        return self

    def __exit__(self, *exception) -> None:
        self.enter(None)
        self._stop.set()
        self._ticker.join(timeout=2)

    def finish(self) -> None:
        """ACE-Step's last report: the bar full but for filing the song, and nothing after."""
        self.enter(None)
        with self._lock:
            self._finished = True
            self._report(STAGES["decoding"][1])

    def enter(self, stage: str | None) -> None:
        """A stage reached (None: the song is done); entering the stage it's in, or one passed, does nothing."""
        # Reports are sent holding the lock, so a tick worked out before a stage began never lands after
        # the stage's own report and runs the bar back (review, 2026-11-04).
        with self._lock:
            if self._finished or stage == self._stage or (stage is not None and self._stage is not None
                                                          and list(STAGES).index(stage) < list(STAGES).index(self._stage)):
                return
            now = time.monotonic()
            if self._stage is not None:
                self.took[self._stage] = now - self._entered
            self._stage, self._entered = stage, now
            if stage is not None:
                self._report(STAGES[stage][0])

    def _tick(self) -> None:
        while not self._stop.wait(TICK_SECONDS):
            with self._lock:
                if self._stage is None:
                    continue
                start, end = STAGES[self._stage]
                share = min(NEVER_PAST, (time.monotonic() - self._entered) / max(self._expected[self._stage], 0.1))
                self._report(start + (end - start) * share)
