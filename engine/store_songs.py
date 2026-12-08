"""Real songs for the store screenshots, made on a rented card by
check_on_modal.py --store-songs: ten songs from everyday ideas, then another take of the first one
whose lines were timed, and its chorus redone, as a person would in the app, each take heard by the recognizer
as the app hears it (song_heard), which times the lines ACE-Step couldn't. The store screenshots' tool loads
them into the window on this Mac. Only Python's own library on this side."""
from __future__ import annotations

from pathlib import Path

from check_redo_lines import section_stretch
from engine_conversation import Conversation

ENGINE = Path(__file__).resolve().parent
IDEAS = [
    "an upbeat pop song about a summer road trip",
    "a dreamy synth-pop song about city lights at night",
    "a gentle acoustic ballad about my grandmother's kitchen",
    "a rock anthem for my soccer team",
    "a lo-fi hip-hop track about rainy Sunday mornings",
    "a birthday song for my friend Maya",
    "a country song about a pickup truck and an open field",
    "a calm piano piece for studying",
    "a Christmas song about snow and family",
    "an R&B love song about late-night phone calls",
]
INSTRUMENTAL = {"a calm piano piece for studying"}
WAIT_SECONDS, READY_SECONDS = 1800, 3600


def make(python: str, models: Path, out: Path, environment: dict) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    events: list[dict] = []
    with open(out / "engine.log", "w") as log:
        engine = Conversation([python, "-m", "music_engine", "--models-folder", str(models)], cwd=str(ENGINE), env=environment, log=log)

        def until(*names: str, seconds: float = WAIT_SECONDS) -> dict:
            got = engine.until(*names, seconds=seconds)
            events.extend(got)
            return got[-1]

        def lines_and_hearing(request_id: str, text: dict) -> None:
            """A vocal take's line times, then its hearing, asked for as the app asks once a take is filed."""
            until("song_lines")
            engine.send(type="hear", request_id=request_id, file=str(out / f"{request_id}.flac"), lyrics=text["lyrics"],
                        language=text["language"])
            until("song_heard", "failed")

        if until("ready", "failed", seconds=READY_SECONDS)["event"] != "ready":
            return {"failed": events[-1], "events": events}
        texts: dict[str, dict] = {}
        for number, idea in enumerate(IDEAS, 1):
            request_id = f"song-{number}"
            instrumental = idea in INSTRUMENTAL
            engine.send(type="make_song", request_id=request_id, output_file=str(out / f"{request_id}.flac"), idea=idea,
                        instrumental=instrumental, seed=1000 + number)
            text = until("song_text", "failed")
            if text["event"] != "song_text":
                continue
            texts[request_id] = {key: text[key] for key in ("caption", "lyrics", "language", "bpm", "key", "time_signature")}
            if until("song_done", "failed", "cancelled")["event"] == "song_done" and not instrumental:
                lines_and_hearing(request_id, texts[request_id])
        # The song shown with its takes: the first whose lines were timed in a part of two lines or more,
        # so its chorus can be redone as the app redoes one (the first song's lines once came back untimed).
        done = {event["request_id"]: event for event in events if event["event"] == "song_done"}
        lines = {event["request_id"]: event["lines"] for event in events if event["event"] == "song_lines"}
        hero = next((request_id for request_id in texts if request_id in done and lines.get(request_id)
                     and section_stretch(texts[request_id]["lyrics"], lines[request_id], done[request_id]["length_seconds"])), None)
        if hero:
            text, length = texts[hero], done[hero]["length_seconds"]
            # Another take: the song's own text, a new seed, as Make another take sends it.
            engine.send(type="make_song", request_id=f"{hero}-take-2", output_file=str(out / f"{hero}-take-2.flac"),
                        idea=IDEAS[int(hero.split("-")[1]) - 1], length_seconds=length, seed=2001, text=text)
            if until("song_done", "failed", "cancelled")["event"] == "song_done":
                lines_and_hearing(f"{hero}-take-2", text)
            # Its chorus redone, keeping the beat, as Redo sends it.
            start, end, _, part = section_stretch(text["lyrics"], lines[hero], length)
            engine.send(type="redo_part", request_id=f"{hero}-redo", output_file=str(out / f"{hero}-redo.flac"),
                        source_file=str(out / f"{hero}.flac"), caption=text["caption"], lyrics=text["lyrics"],
                        language=text["language"], bpm=text["bpm"], key=text["key"], time_signature=text["time_signature"],
                        length_seconds=length, start=start, end=end, seed=3001, mode="keep_beat")
            if until("song_done", "failed", "cancelled")["event"] == "song_done":
                lines_and_hearing(f"{hero}-redo", text)
            events.append({"event": "store_takes", "request_id": hero, "take": f"{hero}-take-2", "redo": f"{hero}-redo",
                           "part": part, "start": start, "end": end})
        engine.close()
    return {"ideas": IDEAS, "events": events, "files": {path.name: path.read_bytes() for path in out.glob("*.flac")},
            "log": (out / "engine.log").read_text()[-20000:]}
