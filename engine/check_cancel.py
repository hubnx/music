"""How long a press waits behind a take the best take first makes in the background, measured on a rented card
(check_on_modal.py --cancel): once canceled, the engine stops a take at ACE-Step's next mark, before its music or
before decoding it (acestep_engine.py › _make_music), so the person's take should wait a stretch, never a take.
One take is made whole first and timed; then, at each moment of a
background take (just after its music starts, half way, and in its decoding, as fractions of the whole take's
time), it's canceled and the person's take sent at once, as the app does. Timed from the cancel: to the `cancelled`
event, to the person's take starting its music, and to it being done. Only Python's own library on this side."""
from __future__ import annotations

import time
from pathlib import Path

from engine_conversation import Conversation

ENGINE = Path(__file__).resolve().parent
LENGTH_SECONDS = 150
MOMENTS = (("music begun", 0.15), ("half way", 0.5), ("decoding", 0.85))  # where in a whole take the press comes
REPEATS = 2
READY_SECONDS = 30 * 60  # the first start downloads the models
WAIT_SECONDS = 15 * 60


def run(python: str, models: Path, out: Path, environment: dict, song: dict) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    timeline: list[dict] = []
    with open(out / "engine.log", "w") as log:
        engine = Conversation([python, "-m", "music_engine", "--models-folder", str(models)], cwd=str(ENGINE), env=environment, log=log)
        started = time.monotonic()

        def until(*names: str, seconds: float = WAIT_SECONDS) -> dict:
            events = engine.until(*names, seconds=seconds)
            now = round(time.monotonic() - started, 2)
            timeline.extend({**event, "at": now} for event in events)
            return events[-1]

        def take(request_id: str, seed: int) -> None:
            engine.send(type="make_song", request_id=request_id, output_file=str(out / f"{request_id}.flac"), idea="",
                        length_seconds=LENGTH_SECONDS, seed=seed, text=song)

        if until("ready", "failed", seconds=READY_SECONDS)["event"] != "ready":
            return {"failed": timeline[-1], "log": (out / "engine.log").read_text()[-30000:]}
        # A whole take, timed from its request to done: the moments are fractions of it.
        sent = time.monotonic()
        take("whole", 1)
        until("song_done", "failed")
        whole = time.monotonic() - sent
        until("song_lines", seconds=120)  # its lyric timing, so nothing else waits behind the next
        rows = []
        for name, fraction in MOMENTS:
            for repeat in range(REPEATS):
                background, person = f"background-{name}-{repeat}", f"person-{name}-{repeat}"
                take(background, 100 + repeat)
                time.sleep(whole * fraction)
                pressed = time.monotonic()
                engine.send(type="cancel", request_id=background)
                take(person, 200 + repeat)  # sent at once, behind it, as the app does
                cancelled = music = None
                while True:
                    event = until("cancelled", "song_done", "progress", "failed")
                    now = time.monotonic() - pressed
                    if event.get("request_id") == background and event["event"] in ("cancelled", "song_done"):
                        cancelled = (now, event["event"])
                    if event.get("request_id") == person and event["event"] == "progress" and event.get("stage") == "music" and music is None:
                        music = now
                    if event.get("request_id") == person and event["event"] in ("song_done", "failed"):
                        rows.append({"moment": name, "repeat": repeat, "background": cancelled[1] if cancelled else "?",
                                     "cancelled_after": round(cancelled[0], 1) if cancelled else None,
                                     "person_music_after": round(music, 1) if music is not None else None,
                                     "person_done_after": round(now, 1), "background_file_left": (out / f"{background}.flac").exists()})
                        break
                until("song_lines", seconds=120)
        engine.close()
    return {"whole_seconds": round(whole, 1), "rows": rows, "timeline": timeline, "log": (out / "engine.log").read_text()[-30000:]}


def summary(result: dict) -> str:
    lines = [f"a whole take, request to done: {result['whole_seconds']} s"]
    for name, _ in MOMENTS:
        mine = [row for row in result["rows"] if row["moment"] == name]
        waits = [row["person_music_after"] for row in mine if row["person_music_after"] is not None]
        lines.append(f"pressed with the background take's {name}: the person's music started {', '.join(f'{wait} s' for wait in waits)} after the press;"
                     f" the background take {', '.join(f'{row['background']} after {row['cancelled_after']} s' for row in mine)};"
                     f" its file left: {any(row['background_file_left'] for row in mine)}")
    return "\n".join(lines)
