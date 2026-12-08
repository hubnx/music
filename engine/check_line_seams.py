"""Fix this line's measurement run (its bar: the patch must not be heard), on a rented
card (check_on_modal.py --line-seams).

It takes the laptop test's song that loses lines (or a song the engine writes from an idea, its text kept from the first
take for the other five, as Make another take keeps it), makes it with six seeds, and finds each take's skipped lines,
two a take.
Each skipped line is made again five times the way Fix this line will make it: the whole lyrics, a stretch fitted to
the line's syllables at the song's tempo, keeping the beat (check_line_fix.py's line-fitted, best of 3 bringing back 6
of 8). Every try is heard whole.

Unlike check_line_fix.py, every candidate is kept: each take whole, and each try's audio from 8 s before its stretch
to 8 s after. Their seams are then measured on this Mac against each take's own spread (measure_line_seams.py), which
sets the thresholds the build uses. Only Python's own library on this side; the windows are cut by the engine's Python.
"""
from __future__ import annotations

import json
import subprocess
import time
from pathlib import Path

from check_line_fix import TRY_SEEDS, fitted_stretch
from check_redo_lines import LENGTH_SECONDS, READY_SECONDS, SEEDS, SKIPPED_LINES_A_TAKE, WAIT_SECONDS
from music_engine.line_times import line_times
from engine_conversation import Conversation

ENGINE = Path(__file__).resolve().parent
WINDOW_SECONDS = 8.0  # kept on each side of a try's stretch: enough for its seams, the lines beside it, and listening


def run(python: str, models: Path, out: Path, environment: dict, song: dict | None, idea: str | None = None) -> dict:
    """On the card: the takes, each heard; then each skipped line's tries, each heard whole, and a window of each kept.
    With an idea and no song, the first take is written from the idea and its text kept for the rest."""
    out.mkdir(parents=True, exist_ok=True)
    events: list[dict] = []
    takes: list[dict] = []
    tries: list[dict] = []
    with open(out / "engine.log", "w") as log:
        engine = Conversation([python, "-m", "music_engine", "--models-folder", str(models)], cwd=str(ENGINE), env=environment, log=log)

        def until(*names: str, seconds: float = WAIT_SECONDS) -> dict:
            got = engine.until(*names, seconds=seconds)
            events.extend(got)
            return got[-1]

        def hear(request_id: str, file: Path) -> list[dict] | None:
            engine.send(type="hear", request_id=request_id, file=str(file), lyrics=song["lyrics"], language=song["language"])
            return until("song_heard", "failed").get("lines")

        if until("ready", "failed", seconds=READY_SECONDS)["event"] != "ready":
            return {"failed": events[-1], "events": events, "log": (out / "engine.log").read_text()[-30000:]}
        length_asked = LENGTH_SECONDS if song else None  # an idea's song: the length its text suggests
        for seed in SEEDS:
            name = f"take-{seed}"
            file = out / f"{name}.flac"
            engine.send(type="make_song", request_id=name, output_file=str(file), idea=idea or "", length_seconds=length_asked,
                        seed=seed, text=song)
            done = until("song_done", "failed", "cancelled")
            if song is None:  # the first take of an idea: its text, as the engine wrote it, for every take after
                written = next((event for event in reversed(events) if event.get("event") == "song_text" and event.get("request_id") == name), None)
                if written is None or done["event"] != "song_done":
                    return {"failed": {"no_text": done}, "events": events, "log": (out / "engine.log").read_text()[-30000:]}
                song = {key: written[key] for key in ("caption", "lyrics", "language", "bpm", "key", "time_signature")}
                length_asked = done["length_seconds"]
            if done["event"] != "song_done":
                continue
            lines = until("song_lines")["lines"]
            heard = hear(f"hear-{name}", file)
            if not lines or not heard:
                file.unlink(missing_ok=True)
                continue
            times = line_times(lines, heard)
            length = done["length_seconds"]
            takes.append({"take": name, "length": length, "times": times, "heard": heard})
            skipped = [index for index, line in enumerate(heard) if line["sung"] == 0 and times[index]]
            for index in skipped[:SKIPPED_LINES_A_TAKE]:
                text = heard[index]["text"]
                start, end = fitted_stretch(*times[index], text, song["bpm"], length)
                for attempt, try_seed in enumerate(TRY_SEEDS, 1):
                    request_id = f"{name}-line{index + 1}-try{attempt}"
                    redone = out / f"{request_id}.flac"
                    began = time.monotonic()
                    engine.send(type="redo_part", request_id=request_id, output_file=str(redone), source_file=str(file),
                                caption=song["caption"], lyrics=song["lyrics"], language=song["language"], bpm=song["bpm"],
                                key=song["key"], time_signature=song["time_signature"], length_seconds=length,
                                start=start, end=end, seed=try_seed, mode="keep_beat", time_lines=False)
                    made = until("song_done", "failed", "cancelled")
                    row = {"take": name, "line": index, "text": text, "try": attempt, "start": start, "end": end}
                    if made["event"] != "song_done":
                        tries.append(row | {"failed": made.get("error") or made["event"]})
                        continue
                    until("song_lines")  # at once and empty: the app's tries aren't timed (time_lines)
                    after = hear(f"hear-{request_id}", redone)
                    seconds = round(time.monotonic() - began, 1)
                    first, last = max(0.0, start - WINDOW_SECONDS), min(length, end + WINDOW_SECONDS)
                    window = out / f"{request_id}-window.flac"
                    cut = subprocess.run([python, str(ENGINE / "measure_line_seams.py"), "--cut", str(redone), str(window), str(first), str(last)],
                                         capture_output=True, text=True)
                    if cut.returncode != 0:
                        # Stopped at the first: without its windows the run measures nothing (the first run, 2026-11-18,
                        # spent its hour so, the cutter refused by the card's Python 3.11).
                        engine.close()
                        return {"failed": {"cut_failed": cut.stderr[-2000:]}, "events": events, "log": (out / "engine.log").read_text()[-30000:]}
                    redone.unlink(missing_ok=True)  # the window is what's kept: a whole take is about 30 MB
                    tries.append(row | {"heard": None if after is None else [line["sung"] for line in after], "seconds": seconds,
                                        "window": window.name, "window_start": first})
                    (out / "tries.json").write_text(json.dumps(tries, indent=1))  # kept as it goes
        engine.close()
    return {"song": song, "takes": takes, "tries": tries, "events": events, "log": (out / "engine.log").read_text()[-30000:]}


def write(folder: Path, result: dict) -> str:
    """The run's records and files on this Mac, then its seams measured (measure_line_seams.py's own text)."""
    for file_name, data in result.get("files", {}).items():
        (folder / file_name).write_bytes(data)
    (folder / "engine.log").write_text(result.get("log", ""))
    if "failed" in result:
        return f"Failed: {json.dumps(result['failed'])[:2000]}\nLog: {folder / 'engine.log'}"
    (folder / "song.json").write_text(json.dumps(result["song"], indent=1))
    (folder / "takes.json").write_text(json.dumps(result["takes"], indent=1))
    (folder / "tries.json").write_text(json.dumps(result["tries"], indent=1))
    (folder / "events.jsonl").write_text("".join(json.dumps(event) + "\n" for event in result["events"]))
    tried = [row for row in result["tries"] if "heard" in row]
    lines = {(row["take"], row["line"]) for row in result["tries"]}
    return (f"{len(result['takes'])} takes, {len(lines)} skipped lines, {len(tried)} tries kept in {folder}.\n"
            "Measure them on this Mac: UV_CACHE_DIR=local/uv-cache UV_PYTHON_INSTALL_DIR=local/python local/tools/uv run --no-project "
            f"--python 3.12 --with numpy --with soundfile python engine/measure_line_seams.py {folder}")
