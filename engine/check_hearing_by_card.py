"""Whether a card acting as 8 GB makes songs that sing less, or hears them worse (approved 2026-11-18).
In the 0.1.41 release gate the hearing's guard (hearing.py: a hearing that misses more than
half a take's lines marks nothing) fired on 1 to 3 songs in 10 at 8 GB and on none in 10 at 16 GB, but seeds alone
don't make the same songs (the lyrics are written afresh). Here they are the same: 20 song texts kept from the store
pictures' runs (local/store-screens/songs*/events.jsonl, all English), passed in with the same seed at each size.

- **made at 8 GB, heard at 8 GB**: as an 8 GB card does (the recognizer loaded afresh for each hearing);
- **made at 8 GB, heard at 16 GB**: the same files heard again by a fresh engine acting as 16 GB on the same card (the
  recognizer kept loaded);
- **made at 16 GB, heard at 16 GB**: the same texts and seeds on a second card.
Each hearing's every line, before the guard, from the engine's log (hearing.py › hearing_lines).

The rule, set before the data (2026-11-18), on the 8 GB takes heard both ways:
1. The 16 GB hearing hears at least half the lines the 8 GB hearing missed (pooled over the takes): the 8 GB hearing is
   at fault; fix it in the engine, first what differs when it's loaded afresh.
2. Else, the two agree within 2 sung lines on every take: 8 GB takes really sing less; find what differs in the 8 GB
   music path, and show those takes' heard lines and Not sung marks.
3. Anything between: the numbers go to the maintainers to decide.
Only Python's own library on this side."""
from __future__ import annotations

import re
from pathlib import Path

from check_redo_lines import READY_SECONDS, WAIT_SECONDS
from engine_conversation import Conversation

ENGINE = Path(__file__).resolve().parent
SONGS = 20
LINES_AT_LEAST = 8  # a text with fewer lines to sing isn't a song to hear (one kept text is a 15 s sketch)


def texts_from(events_files: list[Path], count: int = SONGS) -> list[dict]:
    """The first `count` distinct texts the engine wrote, in the files' order."""
    import json

    found: dict[str, dict] = {}
    for file in events_files:
        for line in file.read_text().splitlines():
            event = json.loads(line)
            if event.get("event") != "song_text" or event["lyrics"] in found:
                continue
            if sum(1 for text in event["lyrics"].splitlines() if text.strip() and not text.strip().startswith("[")) >= LINES_AT_LEAST:
                found[event["lyrics"]] = {key: event[key] for key in ("caption", "lyrics", "language", "bpm", "key", "time_signature", "length_seconds")}
    return list(found.values())[:count]


def run(python: str, models: Path, out: Path, environment: dict, texts: list[dict], memory_gb: int, again: dict | None) -> dict:
    """Each text made and heard acting as `memory_gb`; with `again` (a 16 GB card's environment), each take heard once
    more by a fresh engine acting as that card, on the same files."""
    out.mkdir(parents=True, exist_ok=True)
    rows: list[dict] = []
    logs: dict[str, str] = {}
    made = engine_run(python, models, out, environment, f"made at {memory_gb} GB", logs, lambda engine, step: [
        step(number, engine, {"type": "make_song", "request_id": f"song-{number}", "output_file": str(out / f"song-{number}.flac"), "idea": "",
                              "text": {key: text[key] for key in ("caption", "lyrics", "language", "bpm", "key", "time_signature")},
                              "length_seconds": text["length_seconds"], "seed": number * 101}, text)
        for number, text in enumerate(texts, 1)])
    rows += [row | {"made_gb": memory_gb, "heard_gb": memory_gb} for row in made]
    if again:
        heard = engine_run(python, models, out, again, "heard at 16 GB", logs, lambda engine, step: [
            step(row["song"], engine, None, texts[row["song"] - 1]) for row in made if row.get("file")])
        rows += [row | {"made_gb": memory_gb, "heard_gb": 16} for row in heard]
    return {"rows": rows, "logs": logs}


def engine_run(python: str, models: Path, out: Path, environment: dict, name: str, logs: dict, steps) -> list[dict]:
    """One engine's requests, each step's hearing read from its own part of the log."""
    log_file = out / f"engine {name}.log"
    read_to = 0

    def logged_since() -> str:
        nonlocal read_to
        text = log_file.read_text(errors="replace")
        part, read_to = text[read_to:], len(text)
        return part

    def step(number: int, engine: Conversation, request: dict | None, text: dict) -> dict:
        """A take made (request) or the kept one, then heard; its every line's count before the guard."""
        file = out / f"song-{number}.flac"
        row: dict = {"song": number}
        if request:
            engine.send(**request)
            done = engine.until("song_done", "failed", "cancelled", seconds=WAIT_SECONDS)[-1]
            if done["event"] != "song_done":
                return row | {"failed": done.get("error") or done["event"], "log": logged_since()[-3000:]}
        engine.send(type="hear", request_id=f"hear-{number}-{'own' if request else 'again'}", file=str(file), lyrics=text["lyrics"], language=text["language"])
        heard = engine.until("song_heard", seconds=WAIT_SECONDS)[-1]
        logged = logged_since()
        counts = re.findall(r"hearing_lines sung=([\d,]*)", logged)
        return row | {"file": file.name, "lines": [int(count) for count in counts[-1].split(",") if count] if counts else None,
                      "guard": bool(heard.get("mostly_unheard")), "little_singing": bool(heard.get("little_singing")),
                      "failed": "hearing_failed" if "hearing_failed" in logged else None}

    with open(log_file, "w") as log:
        engine = Conversation([python, "-m", "music_engine", "--models-folder", str(models)], cwd=str(ENGINE), env=environment, log=log)
        ready = engine.until("ready", "failed", seconds=READY_SECONDS)[-1]
        rows = steps(engine, step) if ready["event"] == "ready" else [{"failed": f"engine not ready: {ready}"}]
        engine.close()
    logs[name] = log_file.read_text(errors="replace")
    return rows


def sung(lines: list[int] | None) -> int | None:
    return None if lines is None else sum(1 for count in lines if count > 0)


def summary(rows: list[dict]) -> str:
    def take(made: int, heard: int, number: int) -> dict | None:
        return next((row for row in rows if row.get("made_gb") == made and row.get("heard_gb") == heard and row.get("song") == number), None)

    numbers = sorted({row["song"] for row in rows if "song" in row})
    out = ["song | lines | made 8, heard 8 | made 8, heard 16 | made 16, heard 16   (lines sung; * the guard fired, nothing marked)"]
    missed = recovered = within = compared = 0
    for number in numbers:
        cells = []
        for made, heard in ((8, 8), (8, 16), (16, 16)):
            row = take(made, heard, number)
            cells.append("—" if not row or row.get("lines") is None else f"{sung(row['lines'])}{'*' if row.get('guard') else ''}"
                         + (f" ({row['failed']})" if row and row.get("failed") else ""))
        eight, again = take(8, 8, number), take(8, 16, number)
        total = next((len(row["lines"]) for row in (eight, again, take(16, 16, number)) if row and row.get("lines")), "?")
        out.append(f"song-{number} | {total} | " + " | ".join(cells))
        if eight and again and eight.get("lines") and again.get("lines") and len(eight["lines"]) == len(again["lines"]):
            gone = [index for index, count in enumerate(eight["lines"]) if count == 0]
            missed += len(gone)
            recovered += sum(1 for index in gone if again["lines"][index] > 0)
            compared += 1
            within += abs(sung(eight["lines"]) - sung(again["lines"])) <= 2
    guard = {key: sum(1 for number in numbers if (row := take(*key, number)) and row.get("guard")) for key in ((8, 8), (8, 16), (16, 16))}
    out.append(f"\nthe guard fired: made and heard at 8 GB {guard[(8, 8)]} of {len(numbers)}; the same takes heard at 16 GB {guard[(8, 16)]}; "
               f"made and heard at 16 GB {guard[(16, 16)]}")
    share = recovered / missed if missed else 0.0
    out.append(f"of the {missed} lines the 8 GB hearing missed in {compared} takes, the 16 GB hearing heard {recovered} ({share:.0%}); "
               f"the two within 2 sung lines on {within} of {compared} takes")
    if compared and share >= 0.5:
        verdict = "rule 1: the 8 GB hearing is at fault"
    elif compared and within == compared:
        verdict = "rule 2: 8 GB takes really sing less"
    else:
        verdict = "rule 3: between: the numbers to the maintainers"
    out.append(f"by the rule set before the data: {verdict}")
    return "\n".join(out)
