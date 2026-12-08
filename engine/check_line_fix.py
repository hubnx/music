"""Fix this line, measured on a rented card (check_on_modal.py --line-fix): a skipped line made again the way
asked for on 2026-11-12 ("2-3 times with the specific line missing... compare the best and patch at the exact
location"). The laptop test's song that loses lines (check_lyrics_sung.OWNER_SONG), six seeds through the engine's
protocol, each take heard; each line the singer skipped (two a take) made again five times each of three ways,
every redone take heard whole with the song's lyrics:
- **line-keep**: its own stretch, keeping the beat, with the whole song's lyrics (run 2's way);
- **line-fitted**: the whole song's lyrics, in a stretch widened to fit the line's syllables at the song's tempo, as
  every line that never came back in the first run sat in a 2-second stretch.
The first run (2026-11-12, kept beside under its date) also sent the missing line alone as the lyrics, in its own
stretch and a fitted one ("talk to the engine directly"): 0 of 7 and 1 of 7 lines back at best of 3, so they're
dropped.
Counted per way: the skipped lines heard in at least one of the first 3 tries and of all 5, the seconds a try takes
with its hearing, and the other lines a try lost. The threshold, set before the data
(2026-11-12): a way whose best of 3 brings back at least half the skipped lines becomes *Fix this line*.
Only the counts are kept, not the redone takes. Only Python's own library on this side."""
from __future__ import annotations

import json
import re
import time
from pathlib import Path

from check_redo_lines import LENGTH_SECONDS, READY_SECONDS, SEEDS, SKIPPED_LINES_A_TAKE, WAIT_SECONDS, line_stretch, sung_sections
from music_engine.line_times import line_times
from engine_conversation import Conversation

ENGINE = Path(__file__).resolve().parent
TRY_SEEDS = (701, 702, 703, 704, 705)
BEST_OF = (3, 5)
WAYS = (("line-keep", "song", "own"), ("line-fitted", "song", "fitted"))
BEATS_A_SYLLABLE = 0.5  # a sung syllable on an eighth note, as most pop lines go
BREATH_SECONDS = 0.6


def syllables(text: str) -> int:
    """About how many syllables a line has: its words' vowel groups, each word at least one."""
    return sum(max(1, len(re.findall(r"[aeiouy]+", word))) for word in re.findall(r"[a-z']+", text.lower()))


def fitted_stretch(start: float, end: float, text: str, bpm: float, length: float) -> tuple[float, float]:
    """The line's own stretch, widened evenly where it's shorter than its syllables take at the song's tempo."""
    first, last = line_stretch(start, end, length)
    needed = syllables(text) * BEATS_A_SYLLABLE * 60 / bpm + BREATH_SECONDS
    if last - first >= needed:
        return first, last
    grow = (needed - (last - first)) / 2
    return round(max(0.0, first - grow), 2), round(min(length, last + grow), 2)


def run(python: str, models: Path, out: Path, environment: dict, song: dict) -> dict:
    """On the card: the takes, then each skipped line's tries, each heard, through the engine as the app drives it."""
    out.mkdir(parents=True, exist_ok=True)
    events: list[dict] = []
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
        sections = sung_sections(song["lyrics"])
        for seed in SEEDS:
            name = f"take-{seed}"
            file = out / f"{name}.flac"
            engine.send(type="make_song", request_id=name, output_file=str(file), idea="", length_seconds=LENGTH_SECONDS,
                        seed=seed, text=song)
            done = until("song_done", "failed", "cancelled")
            if done["event"] != "song_done":
                continue
            lines = until("song_lines")["lines"]
            heard = hear(f"hear-{name}", file)
            if not lines or not heard:
                continue
            times = line_times(lines, heard)
            length = done["length_seconds"]
            skipped = [index for index, line in enumerate(heard) if line["sung"] == 0 and times[index]]
            for index in skipped[:SKIPPED_LINES_A_TAKE]:
                text = heard[index]["text"]
                stretches = {"own": line_stretch(*times[index], length), "fitted": fitted_stretch(*times[index], text, song["bpm"], length)}
                for way, words, stretch in WAYS:
                    start, end = stretches[stretch]
                    lyrics = song["lyrics"] if words == "song" else f"[{sections[index][1]}]\n{text}"
                    for attempt, try_seed in enumerate(TRY_SEEDS, 1):
                        request_id = f"{name}-line{index + 1}-{way}-try{attempt}"
                        redone = out / f"{request_id}.flac"
                        began = time.monotonic()
                        engine.send(type="redo_part", request_id=request_id, output_file=str(redone), source_file=str(file),
                                    caption=song["caption"], lyrics=lyrics, language=song["language"], bpm=song["bpm"],
                                    key=song["key"], time_signature=song["time_signature"], length_seconds=length,
                                    start=start, end=end, seed=try_seed, mode="keep_beat")
                        made = until("song_done", "failed", "cancelled")
                        row = {"take": name, "line": index, "text": text, "way": way, "try": attempt, "start": start, "end": end}
                        if made["event"] != "song_done":
                            tries.append(row | {"failed": made.get("error") or made["event"]})
                            continue
                        until("song_lines")
                        after = hear(f"hear-{request_id}", redone)
                        redone.unlink(missing_ok=True)  # the counts are what's kept: a take is about 30 MB
                        lost = None if after is None else sum(1 for other, verdict in enumerate(heard)
                                                              if other != index and verdict["sung"] > 0 and after[other]["sung"] == 0)
                        tries.append(row | {"heard": None if after is None else after[index]["sung"] > 0, "other_lost": lost,
                                            "seconds": round(time.monotonic() - began, 1)})
                        (out / "tries.json").write_text(json.dumps(tries, indent=1))  # kept as it goes
        engine.close()
    return {"song": song, "tries": tries, "events": events, "log": (out / "engine.log").read_text()[-30000:]}


def best_of(tries: list[dict], way: str, count: int) -> int:
    """The skipped lines that one of a way's first `count` tries brought back, heard."""
    lines = {(row["take"], row["line"]) for row in tries}
    return sum(1 for line in lines if any(row.get("heard") for row in tries
                                          if row["way"] == way and (row["take"], row["line"]) == line and row["try"] <= count))


def summary(tries: list[dict]) -> str:
    """Per way: the skipped lines heard in one of its first 3 tries and of all 5, a try's time, the lines it lost."""
    skipped = len({(row["take"], row["line"]) for row in tries})
    rows, meeting = [], []
    for way, _, _ in WAYS:
        mine = [row for row in tries if row["way"] == way and "heard" in row]
        if not mine:
            rows.append(f"{way}: no tries made")
            continue
        three, five = best_of(tries, way, 3), best_of(tries, way, 5)
        seconds = sorted(row["seconds"] for row in mine)
        lost = [row["other_lost"] for row in mine if row["other_lost"] is not None]
        lost_a_try = f"{sum(lost) / len(lost):.2f}" if lost else "?"
        rows.append(f"{way}: best of 3 brings back {three} of {skipped} skipped lines, best of 5 {five};"
                    f" {sum(1 for row in mine if row['heard'])} of {len(mine)} tries heard the line;"
                    f" a try {seconds[len(seconds) // 2]} s with its hearing (median); other lines lost {lost_a_try} a try")
        if skipped and three * 2 >= skipped:
            meeting.append(way)
    rows.append(f"threshold, best of 3 bringing back at least half: {', '.join(meeting) or 'no way meets it'}")
    return "\n".join(rows)
