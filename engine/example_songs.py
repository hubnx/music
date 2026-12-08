"""The example songs the website and the setup screen play (docs/features/first-run.md › Next), made on a
rented card by check_on_modal.py --example-songs through the engine's protocol, as the app makes them: each
idea three times (its words written once, then two more takes of them, as Make another take does), every
take heard by the recognizer as the app hears it, and the take that sang the most of its lines kept, as a
person keeps their best take. Into local/example-songs/; site/scripts/example-songs.ts turns the kept takes
into the site's files. Only Python's own library on this side."""
from __future__ import annotations

from pathlib import Path

from engine_conversation import Conversation

ENGINE = Path(__file__).resolve().parent
# (what it's called on the site, the idea as typed, what the request adds)
EXAMPLES = [
    ("Summer road trip", "an upbeat pop song about a summer road trip, bright synths and handclaps, a big singalong chorus", {}),
    ("Coming home", "a heartfelt acoustic ballad about coming home, fingerpicked guitar and a soft male vocal", {}),
    ("Chasing dreams", "a confident hip-hop track about chasing your dreams, hard drums and a deep bass line", {}),
    ("Never give up", "an anthemic rock song about never giving up, big guitars and pounding drums", {}),
    ("Rainy afternoon", "a laid-back lo-fi song about a rainy afternoon, dusty piano and soft vinyl crackle", {}),
    ("Happy birthday, Maya", "a happy birthday song with a big singalong chorus", {"name_line": "Happy birthday, dear Maya"}),
    ("Bajo la luna", "una canción de amor romántica en español, guitarra acústica y una voz cálida", {}),
    ("Study piano", "a calm solo piano piece for studying", {"instrumental": True, "length_seconds": 60}),
    ("Old friends", "a country song about a small town and old friends, acoustic guitar and pedal steel", {}),
]
SONG_SECONDS = 120  # long enough to hear verse and chorus, small enough for the site
TAKES = 3
WAIT_SECONDS, READY_SECONDS = 1800, 3600


def make(python: str, models: Path, out: Path, environment: dict, titles: list[str] | None = None) -> dict:
    """Every example, or only those titled (making one again without the rest)."""
    out.mkdir(parents=True, exist_ok=True)
    events: list[dict] = []
    picks: list[dict] = []
    with open(out / "engine.log", "w") as log:
        engine = Conversation([python, "-m", "music_engine", "--models-folder", str(models)], cwd=str(ENGINE), env=environment, log=log)

        def until(*names: str, seconds: float = WAIT_SECONDS) -> dict:
            got = engine.until(*names, seconds=seconds)
            events.extend(got)
            return got[-1]

        if until("ready", "failed", seconds=READY_SECONDS)["event"] != "ready":
            return {"failed": events[-1], "events": events}
        for number, (title, idea, extra) in enumerate(EXAMPLES, 1):
            if titles and title not in titles:
                continue
            instrumental = extra.get("instrumental", False)
            text: dict | None = None
            takes: list[dict] = []
            for take in range(1, TAKES + 1):
                request_id = f"example-{number}-take-{take}"
                file = out / f"{request_id}.flac"
                request = {"type": "make_song", "request_id": request_id, "output_file": str(file), "idea": idea,
                           "instrumental": instrumental, "length_seconds": extra.get("length_seconds", SONG_SECONDS),
                           "seed": 100 * number + take}
                # The first take writes the words; the others sing the same words again, as another take does.
                request |= {"text": text} if text else {key: value for key, value in extra.items() if key == "name_line"}
                engine.send(**request)
                if text is None:
                    written = until("song_text", "failed")
                    if written["event"] != "song_text":
                        break
                    text = {key: written[key] for key in ("caption", "lyrics", "language", "bpm", "key", "time_signature")}
                done = until("song_done", "failed", "cancelled")
                if done["event"] != "song_done":
                    continue
                sung = None
                if not instrumental:
                    until("song_lines")
                    engine.send(type="hear", request_id=request_id, file=str(file), lyrics=text["lyrics"], language=text["language"])
                    heard = until("song_heard")["lines"]
                    sung = sum(line["sung"] > 0 for line in heard) if heard else 0
                takes.append({"request_id": request_id, "file": file.name, "lines_sung": sung, "seconds": done["seconds"]["total"],
                              "length_seconds": done["length_seconds"]})
            if not takes or text is None:
                continue
            # The take that sang the most lines; an instrumental, its first.
            best = max(takes, key=lambda candidate: candidate["lines_sung"] or 0)
            lines = sum(1 for line in text["lyrics"].splitlines() if line.strip() and not line.strip().startswith("["))
            picks.append({"title": title, "idea": idea, "instrumental": instrumental, **text, "lines": 0 if instrumental else lines,
                          "takes": takes, "kept": best["file"]})
        engine.close()
    # The kept takes only: which was kept, and why, is in the picks; the others have no later use.
    return {"picks": picks, "events": events, "files": {pick["kept"]: (out / pick["kept"]).read_bytes() for pick in picks},
            "log": (out / "engine.log").read_text()[-20000:]}
