"""How long a press of Fix this line takes on a card acting as 8 GB, where the recognizer loads afresh for every hearing
(check_on_modal.py --line-fix-timing; the brief › Speed: under about 30 s, with the wait shown, or it isn't released).

Two kept takes of run 4 (the seams run, check_line_seams.py) are sent to the card with their hearings:
- one whose skipped line a copy puts back (take 6006, line 7);
- one whose copies all fail the measures (take 1001, line 6), answered with no hearing at all.
Each is pressed twice, as a person meets it:
- warm: the take heard first, as the app hears every new take, so its basics are prepared in the idle moment after;
- cold: as after a restart, with nothing prepared.
Only Python's own library on this side."""
from __future__ import annotations

import time
from pathlib import Path

from check_redo_lines import READY_SECONDS, WAIT_SECONDS
from engine_conversation import Conversation

ENGINE = Path(__file__).resolve().parent
# (take, the heard line pressed, counted from 0, what run 4 found)
CASES = (("take-6006", 6, "fixed"), ("take-1001", 5, "not fixed"))


def run(python: str, models: Path, out: Path, environment: dict, song: dict, takes: dict, files: dict) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    for name, data in files.items():
        (out / name).write_bytes(data)
    rows: list[dict] = []
    with open(out / "engine.log", "w") as log:
        def fresh() -> Conversation:
            return Conversation([python, "-m", "music_engine", "--models-folder", str(models)], cwd=str(ENGINE), env=environment, log=log)

        engine = fresh()
        if engine.until("ready", "failed", seconds=READY_SECONDS)[-1]["event"] != "ready":
            return {"failed": "engine not ready", "log": (out / "engine.log").read_text()[-30000:]}
        for warmth in ("warm", "cold"):
            for take, index, expected in CASES:
                record = takes[take]
                source = out / f"{take}.flac"
                lines = [{"text": line["text"], "start": time_[0] if time_ else None, "end": time_[1] if time_ else None}
                         for line, time_ in zip(record["heard"], record["times"])]
                heard = [{"text": line["text"], "sung": line["sung"]} for line in record["heard"]]
                if warmth == "warm":  # heard as the app hears a new take; its basics prepared in the idle moment after
                    engine.send(type="hear", request_id=f"hear-{take}", file=str(source), lyrics=song["lyrics"], language=song["language"])
                    engine.until("song_heard", seconds=WAIT_SECONDS)
                    time.sleep(15)  # the idle moment the preparing takes
                started = time.monotonic()
                engine.send(type="fix_line", request_id=f"fix-{warmth}-{take}", output_file=str(out / f"fixed-{warmth}-{take}.flac"), source_file=str(source),
                            lyrics=song["lyrics"], language=song["language"], bpm=song["bpm"], line=index, lines=lines, heard=heard)
                answer = engine.until("line_fixed", "line_not_fixed", "failed", "cancelled", seconds=WAIT_SECONDS)[-1]
                rows.append({"press": warmth, "take": take, "line": index + 1, "expected": expected, "answer": answer["event"],
                             "seconds": round(time.monotonic() - started, 1)})
            if warmth == "warm":  # as after a restart: a new engine, nothing kept
                engine.close()
                engine = fresh()
                engine.until("ready", "failed", seconds=READY_SECONDS)
        engine.close()
    return {"rows": rows, "log": (out / "engine.log").read_text()[-30000:]}


def summary(rows: list[dict]) -> str:
    return "\n".join(["press | take | line | run 4 found | answer | seconds"] +
                     [f"{row['press']} | {row['take']} | {row['line']} | {row['expected']} | {row['answer']} | {row['seconds']}" for row in rows])
