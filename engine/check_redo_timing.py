"""How far a redone part's line times from the hearing are from the aligner's (check_on_modal.py --redo-timing-check;
asked 2026-11-18). On a card under 16 GB a Redo's lyric timing runs out of memory on nearly every
run, so the app times the redone lines from the take's hearing instead (app/electron/line-times.ts ›
linesTimedByHearing), and those times light the lyrics and draw the lyric video. Here, on a card where both run: six
songs, a part of each made again with its lyric timing, the redone take heard; each line inside the part, its start by
the aligner against its first heard pass. Within about 0.2 s, the fallback is as good; further, the smallest cards show
a fault. Only Python's own library on this side."""
from __future__ import annotations

import statistics
from pathlib import Path

from check_redo_lines import READY_SECONDS, WAIT_SECONDS, section_stretch
from engine_conversation import Conversation

ENGINE = Path(__file__).resolve().parent
IDEAS = ("an upbeat pop song about a summer road trip", "a sad country ballad about leaving home", "a hip-hop track about chasing your dreams",
         "an 80s synthwave song about driving at night", "a rock anthem for my soccer team", "a Christmas song about snow and family")


def run(python: str, models: Path, out: Path, environment: dict) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    rows: list[dict] = []
    with open(out / "engine.log", "w") as log:
        engine = Conversation([python, "-m", "music_engine", "--models-folder", str(models)], cwd=str(ENGINE), env=environment, log=log)
        if engine.until("ready", "failed", seconds=READY_SECONDS)[-1]["event"] != "ready":
            return {"failed": "engine not ready", "log": (out / "engine.log").read_text()[-30000:]}
        for number, idea in enumerate(IDEAS, 1):
            name, file = f"song-{number}", out / f"song-{number}.flac"
            engine.send(type="make_song", request_id=name, output_file=str(file), idea=idea, seed=number * 101)
            events = engine.until("song_done", "failed", "cancelled", seconds=WAIT_SECONDS)
            if events[-1]["event"] != "song_done":
                continue
            text = next(event for event in events if event["event"] == "song_text")
            lines = next((event["lines"] for event in events + engine.until("song_lines", seconds=WAIT_SECONDS) if event["event"] == "song_lines"), None)
            part = section_stretch(text["lyrics"], lines or [], events[-1]["length_seconds"])
            if not part:
                continue
            start, end, _, part_name = part
            redo = out / f"{name}-redo.flac"
            engine.send(type="redo_part", request_id=f"{name}-redo", output_file=str(redo), source_file=str(file), caption=text["caption"],
                        lyrics=text["lyrics"], language=text["language"], bpm=text["bpm"], key=text["key"] or "", time_signature=text["time_signature"] or "",
                        length_seconds=events[-1]["length_seconds"], start=start, end=end, mode="keep_beat")
            done = engine.until("song_done", "failed", "cancelled", seconds=WAIT_SECONDS)
            if done[-1]["event"] != "song_done":
                continue
            aligned = engine.until("song_lines", seconds=WAIT_SECONDS)[-1].get("lines") or []
            engine.send(type="hear", request_id=f"{name}-hear", file=str(redo), lyrics=text["lyrics"], language=text["language"])
            heard = engine.until("song_heard", seconds=WAIT_SECONDS)[-1].get("lines") or []
            # Each line inside the redone part, by the aligner and by its first heard pass, paired in order by words.
            for line, verdict in zip(aligned, heard):
                if line.get("start") is None or not verdict.get("passes") or not (start <= line["start"] <= end):
                    continue
                rows.append({"song": name, "part": part_name, "text": line["text"], "aligner": line["start"], "hearing": verdict["passes"][0]["start"],
                             "apart": round(abs(line["start"] - verdict["passes"][0]["start"]), 2)})
        engine.close()
    return {"rows": rows, "log": (out / "engine.log").read_text()[-30000:]}


def summary(rows: list[dict]) -> str:
    if not rows:
        return "no redone lines timed by both"
    apart = sorted(row["apart"] for row in rows)
    within = sum(1 for value in apart if value <= 0.2)
    return (f"{len(rows)} redone lines in {len({row['song'] for row in rows})} songs: the hearing's start against the aligner's, median "
            f"{statistics.median(apart):.2f} s, 90th percentile {apart[int(0.9 * (len(apart) - 1))]:.2f} s, largest {apart[-1]:.2f} s; "
            f"{within} of {len(rows)} within 0.2 s\n" + "\n".join(f"{row['song']} {row['part']}: {row['apart']} s ({row['text'][:50]})" for row in rows))
