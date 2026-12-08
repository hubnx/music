"""Whether the singer sings an occasion's name line (docs/features/making-songs.md › Backlog: "Happy birthday, dear
Maya" heard at 2 of 6 chorus starts in the demo video's takes), tried on a rented card by check_on_modal.py
--name-line, through the engine's protocol as the app drives it (engine_conversation.py):
- **added** (the app today): each occasion song made with its line, which the engine adds before the first line of
  every chorus (song_text.with_name_line);
- **in place**: the same song's text again, the line instead of each chorus's first line, so the chorus keeps its
  length, with the same seed (as *Make another take* sends a text).
Every take is heard by the recognizer, as the app hears a filed take, and counted: the chorus starts where the name
line was heard, and every written line sung. Only Python's own library on this side."""
from __future__ import annotations

import json
from pathlib import Path

from engine_conversation import Conversation
from music_engine.lyrics_heard import sung_lines
from music_engine.song_text import CHORUS

ENGINE = Path(__file__).resolve().parent
# One idea of each occasion and its line as the app writes it (app/src/words.ts › occasions), with a name typed.
CASES = [
    ("a happy birthday song with a big singalong chorus", "Happy birthday, dear Maya"),
    ("a romantic first-dance song for a wedding", "Emma and Noah, here's to forever"),
    ("a tender anniversary love song about years together", "Rose, I'd choose you all over again"),
    ("a proud graduation song about the road ahead", "Priya, the world is waiting for you"),
    ("a heartfelt thank-you song for a mom", "Thank you, Linda, for everything"),
    ("an upbeat song about a best friend who is always there", "Sam, you'll always be my friend"),
]
SEEDS = (101, 202, 303)
TEXT_KEYS = ("caption", "lyrics", "language", "bpm", "key", "time_signature")
WAIT_SECONDS, READY_SECONDS = 1800, 3600


def in_place(lyrics: str, line: str) -> str:
    """The lyrics with the person's line instead of each chorus's first line, where the engine had added it before."""
    lines = lyrics.split("\n")
    kept: list[str] = []
    index = 0
    while index < len(lines):
        kept.append(lines[index])
        added = CHORUS.match(lines[index]) and index + 1 < len(lines) and lines[index + 1].strip() == line.strip()
        if added and index + 2 < len(lines) and lines[index + 2].strip() and not lines[index + 2].strip().startswith("["):
            kept.append(lines[index + 1])
            index += 3  # the chorus's own first line left out
            continue
        index += 1
    return "\n".join(kept)


def chorus_starts(lyrics: str, line: str) -> list[int]:
    """Where the person's line opens a chorus, as indexes among the written sung lines (the hearing's order)."""
    starts, sung, chorus_open = [], 0, False
    for text in lyrics.split("\n"):
        stripped = text.strip()
        if not stripped:
            continue
        if stripped.startswith("["):
            chorus_open = bool(CHORUS.match(text))
            continue
        if chorus_open and stripped == line.strip():
            starts.append(sung)
        chorus_open = False
        sung += 1
    return starts


def counted(lyrics: str, line: str, heard: list[dict] | None) -> dict:
    written = sung_lines(lyrics)
    starts = chorus_starts(lyrics, line)
    if heard is None or len(heard) != len(written):
        return {"heard": False, "chorus_starts": len(starts), "lines": len(written)}
    return {"heard": True, "chorus_starts": len(starts), "name_sung": sum(1 for at in starts if heard[at]["sung"] > 0),
            "lines": len(written), "lines_sung": sum(1 for verdict in heard if verdict["sung"] > 0)}


def make(python: str, models: Path, out: Path, environment: dict) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    events: list[dict] = []
    takes: list[dict] = []
    with open(out / "engine.log", "w") as log:
        engine = Conversation([python, "-m", "music_engine", "--models-folder", str(models)], cwd=str(ENGINE), env=environment, log=log)

        def until(*names: str, seconds: float = WAIT_SECONDS) -> dict:
            got = engine.until(*names, seconds=seconds)
            events.extend(got)
            return got[-1]

        def take(request_id: str, **request) -> tuple[dict | None, dict | None]:
            """One song made and heard: its text and its hearing, or None where the engine failed."""
            engine.send(type="make_song", request_id=request_id, output_file=str(out / f"{request_id}.flac"), **request)
            text = until("song_text", "failed")
            if text["event"] != "song_text":
                return None, None
            done = until("song_done", "failed", "cancelled")
            if done["event"] != "song_done":
                return text, None
            until("song_lines")
            engine.send(type="hear", request_id=request_id, file=str(out / f"{request_id}.flac"), lyrics=text["lyrics"],
                        language=text["language"])
            heard = until("song_heard", "failed")
            return text, (done | {"heard_lines": heard.get("lines")} if heard["event"] == "song_heard" else done | {"heard_lines": None})

        if until("ready", "failed", seconds=READY_SECONDS)["event"] != "ready":
            return {"failed": events[-1], "events": events}
        for number, (idea, line) in enumerate(CASES, 1):
            for seed in SEEDS:
                added_id = f"case-{number}-seed-{seed}-added"
                text, done = take(added_id, idea=idea, instrumental=False, seed=seed, name_line=line)
                if not text or not done:
                    takes.append({"case": number, "seed": seed, "variant": "added", "failed": True})
                    continue
                takes.append({"case": number, "seed": seed, "variant": "added", "idea": idea, "line": line,
                              **counted(text["lyrics"], line, done["heard_lines"])})
                placed = {key: text[key] for key in TEXT_KEYS} | {"lyrics": in_place(text["lyrics"], line)}
                placed_id = f"case-{number}-seed-{seed}-in-place"
                placed_text, placed_done = take(placed_id, idea=idea, instrumental=False, seed=seed,
                                                length_seconds=done["length_seconds"], text=placed)
                if not placed_text or not placed_done:
                    takes.append({"case": number, "seed": seed, "variant": "in place", "failed": True})
                    continue
                takes.append({"case": number, "seed": seed, "variant": "in place", "idea": idea, "line": line,
                              **counted(placed_text["lyrics"], line, placed_done["heard_lines"])})
                (out / "takes.json").write_text(json.dumps(takes, indent=1))  # kept as it goes: a later failure keeps these
        engine.close()
    return {"takes": takes, "events": events, "log": (out / "engine.log").read_text()[-40000:]}


def summary(takes: list[dict]) -> str:
    """Per variant: the chorus starts where the line was heard, and every line sung, over the takes heard."""
    rows = []
    for variant in ("added", "in place"):
        heard = [take for take in takes if take["variant"] == variant and take.get("heard")]
        failed = sum(1 for take in takes if take["variant"] == variant and not take.get("heard"))
        starts = sum(take["chorus_starts"] for take in heard)
        sung = sum(take["name_sung"] for take in heard)
        lines = sum(take["lines"] for take in heard)
        lines_sung = sum(take["lines_sung"] for take in heard)
        rows.append(f"{variant}: the name line heard at {sung} of {starts} chorus starts"
                    f" ({sung / starts:.0%}); {lines_sung} of {lines} lines sung ({lines_sung / lines:.0%});"
                    f" {len(heard)} takes heard, {failed} not" if starts and lines else f"{variant}: nothing heard ({failed} takes not)")
    return "\n".join(rows)
