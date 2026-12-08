"""Redo this line, measured on a rented card (check_on_modal.py --redo-lines). The laptop test's song with
fewer copies of its parts (the variant that loses lines) is made with
six seeds through the engine's protocol, each take heard as the app hears it (hear → song_heard), and
each line the singer skipped (two a take) is made again five ways: its own timed stretch (what a
Redo this line would cover; the app offers none, as this run decided), keeping the beat and with new music;
the stretch widened to its neighboring lines, both ways; and its whole part, keeping the beat. Each
redone take is heard again: is the line sung now, and which other lines were lost? Each redo is also
measured against its original (check_redo.py). Results: local/engine-check/<card>-redo-lines/, with
listen.md for a listener's ears. The first run (2026-11-10, kept beside under its date) also tried a
sung line with one word changed and a part asked to be softer through the caption: neither took.
Only Python's own library on this side."""
from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path

from engine_conversation import Conversation
from music_engine.line_times import line_times

ENGINE = Path(__file__).resolve().parent
SEEDS = (1001, 2002, 3003, 4004, 5005, 6006)
LENGTH_SECONDS = 171  # the laptop test's song's, as the app sent it (check_lyrics_sung.OWNER_SONG)
# A line's stretch, as the app would have made it: a breath before and after the timed line, and at least
# two seconds, so the model has room for a phrase.
LINE_BEFORE_SECONDS, LINE_AFTER_SECONDS, LINE_SHORTEST_SECONDS = 0.3, 0.3, 2.0
SKIPPED_LINES_A_TAKE = 2  # each made again every way below
# How a skipped line is made again: its own stretch, the stretch widened to the lines beside it, or its
# whole part; keeping the beat (the app's Redo) or with new music (Redo with new music).
VARIANTS = (("line-keep", "line", "keep_beat"), ("line-new", "line", "new_idea"),
            ("wide-keep", "wide", "keep_beat"), ("wide-new", "wide", "new_idea"), ("part-keep", "part", "keep_beat"))
PART_BEFORE_SECONDS, PART_AFTER_SECONDS = 0.5, 1.0  # the app's margins for a part (lyric-lines.ts › songParts)
WAIT_SECONDS = 1800  # a song or a redo on a card
READY_SECONDS = 3600  # the models' download and load before the first song
LAST_WORD = re.compile(r"([\w']+)(\W*)$")


def line_stretch(start: float, end: float, length: float) -> tuple[float, float]:
    """What Redo this line makes again: the line's time with a breath on each side, at least two seconds."""
    first, last = max(0.0, start - LINE_BEFORE_SECONDS), min(length, end + LINE_AFTER_SECONDS)
    if last - first < LINE_SHORTEST_SECONDS:
        middle = (first + last) / 2
        last = min(length, middle + LINE_SHORTEST_SECONDS / 2)
        first = max(0.0, last - LINE_SHORTEST_SECONDS)
        last = min(length, first + LINE_SHORTEST_SECONDS)
    return round(first, 2), round(last, 2)


def section_stretch(lyrics: str, lines: list[dict], length: float) -> tuple[float, float, str, str] | None:
    """A part to make again, as check_on_modal's part redo picks it: the second section with two timed
    lines or more (often the first chorus), or the first; half a second before its lines, a second
    after. Returns start, end, its words and its name."""
    chosen = chosen_section(lyrics, lines, length)
    return chosen[:4] if chosen else None


def chosen_section(lyrics: str, lines: list[dict], length: float) -> tuple[float, float, str, str, list[int]] | None:
    """section_stretch's part, with the numbers of all its lines, timed or not, among the engine's lines
    (check_redo_truth.py aligns the whole part's words)."""
    sections: list[tuple[str, list[tuple[str, dict | None, int]]]] = []
    sung = iter(lines)  # the engine's lines are the sung ones, in order: no section names, no blank lines
    number = 0
    for raw in lyrics.splitlines():
        line = raw.strip()
        if not line:
            continue
        if line.startswith("[") and line.endswith("]"):
            sections.append((line.strip("[] "), []))
            continue
        if not sections:
            sections.append(("", []))
        sections[-1][1].append((line, next(sung, None), number))
        number += 1
    timed = [(name, [(words, time, index) for words, time, index in section if time and time["start"] is not None], section)
             for name, section in sections]
    timed = [part for part in timed if len(part[1]) >= 2]
    if not timed:
        return None
    name, section, whole = timed[1] if len(timed) > 1 else timed[0]
    start = max(0.0, min(time["start"] for _, time, _ in section) - 0.5)
    end = min(length, max(time["end"] for _, time, _ in section) + 1.0)
    return round(start, 2), round(end, 2), " ".join(words for words, _, _ in section), name, [index for _, _, index in whole]


def sung_sections(lyrics: str) -> list[tuple[int, str]]:
    """Each sung line's section, by number and name, in the order the engine's lines and the hearing use."""
    sections: list[tuple[int, str]] = []
    number, name = -1, ""
    for raw in lyrics.splitlines():
        text = raw.strip()
        if not text:
            continue
        if text.startswith("[") and text.endswith("]"):
            number, name = number + 1, text.strip("[] ")
            continue
        if number < 0:
            number = 0
        sections.append((number, name))
    return sections


def stretch_for(kind: str, index: int, times: list[tuple[float, float] | None], sections: list[tuple[int, str]],
                length: float) -> tuple[float, float] | None:
    """What a variant makes again around sung line index: its own stretch, that widened to the timed lines
    beside it, or its part's stretch (its section's timed lines, with the app's margins)."""
    own = times[index]
    if not own:
        return None
    if kind == "line":
        return line_stretch(*own, length)
    if kind == "wide":
        before = next((times[other] for other in range(index - 1, -1, -1) if times[other]), own)
        after = next((times[other] for other in range(index + 1, len(times)) if times[other]), own)
        return round(max(0.0, before[0] - LINE_BEFORE_SECONDS), 2), round(min(length, after[1] + LINE_AFTER_SECONDS), 2)
    timed = [times[other] for other in range(len(times)) if sections[other][0] == sections[index][0] and times[other]]
    return (round(max(0.0, min(time[0] for time in timed) - PART_BEFORE_SECONDS), 2),
            round(min(length, max(time[1] for time in timed) + PART_AFTER_SECONDS), 2))


def planned_redos(take: dict, song: dict) -> list[dict]:
    """What to make again of one take: each skipped line (two a take), every way in VARIANTS."""
    if "file" not in take or not take["lines"] or not take["heard"]:
        return []
    heard, length = take["heard"], take["length"]
    times = line_times(take["lines"], heard)
    sections = sung_sections(song["lyrics"])
    if len(sections) != len(heard):
        raise ValueError(f"{len(sections)} sung lines in the lyrics, {len(heard)} heard")
    common = {"take": take["name"], "source": take["file"], "length": length, "caption": song["caption"], "lyrics": song["lyrics"]}
    redos: list[dict] = []
    skipped = [index for index, line in enumerate(heard) if line["sung"] == 0]
    skipped_timed = [index for index in skipped if times[index]]
    for index in skipped_timed[:SKIPPED_LINES_A_TAKE]:
        for variant, kind, mode in VARIANTS:
            stretch = stretch_for(kind, index, times, sections, length)
            if not stretch:
                continue
            redos.append({**common, "name": f"{take['name']}-line{index + 1}-{variant}", "variant": variant, "part": sections[index][1],
                          "line": index, "text": heard[index]["text"], "start": stretch[0], "end": stretch[1], "mode": mode,
                          "skipped_lines": len(skipped), "skipped_untimed": len(skipped) - len(skipped_timed)})
    return redos


def run(python: str, models: Path, out: Path, environment: dict, song: dict) -> dict:
    """On the card: the takes, the redos and the hearings of each, through the engine as the app drives
    it; then check_redo.py's measures. song: the text as the app keeps it (caption, lyrics, language,
    bpm, key, time_signature)."""
    out.mkdir(parents=True, exist_ok=True)
    events: list[dict] = []
    with open(out / "engine.log", "w") as log:
        engine = Conversation([python, "-m", "music_engine", "--models-folder", str(models)], cwd=str(ENGINE), env=environment, log=log)

        def until(*names: str, seconds: float = WAIT_SECONDS) -> dict:
            got = engine.until(*names, seconds=seconds)
            events.extend(got)
            return got[-1]

        def hear(request_id: str, file: Path, lyrics: str) -> list[dict] | None:
            engine.send(type="hear", request_id=request_id, file=str(file), lyrics=lyrics, language=song["language"])
            return until("song_heard")["lines"]

        if until("ready", "failed", seconds=READY_SECONDS)["event"] != "ready":
            return {"failed": events[-1], "events": events, "log": (out / "engine.log").read_text()[-30000:]}
        takes: list[dict] = []
        for seed in SEEDS:
            name = f"take-{seed}"
            file = out / f"{name}.flac"
            # As the app asks for another take: the song's text given, so nothing is written anew.
            engine.send(type="make_song", request_id=name, output_file=str(file), idea="", length_seconds=LENGTH_SECONDS,
                        seed=seed, text=song)
            done = until("song_done", "failed", "cancelled")
            if done["event"] != "song_done":
                takes.append({"name": name, "seed": seed, "failed": done})
                continue
            lines = until("song_lines")["lines"]
            takes.append({"name": name, "seed": seed, "file": str(file), "length": done["length_seconds"],
                          "seconds": done["seconds"]["total"], "lines": lines, "heard": hear(f"hear-{name}", file, song["lyrics"])})
        redos = [redo for take in takes for redo in planned_redos(take, song)]
        for redo in redos:
            file = out / f"{redo['name']}.flac"
            engine.send(type="redo_part", request_id=redo["name"], output_file=str(file), source_file=redo["source"],
                        caption=redo["caption"], lyrics=redo["lyrics"], language=song["language"], bpm=song["bpm"],
                        key=song["key"], time_signature=song["time_signature"], length_seconds=redo["length"],
                        start=redo["start"], end=redo["end"], seed=None, mode=redo["mode"])
            done = until("song_done", "failed", "cancelled")
            if done["event"] != "song_done":
                redo["failed"] = done
                continue
            redo["file"] = str(file)
            redo["seconds"] = done["seconds"]["total"]
            redo["lines"] = until("song_lines")["lines"]
            redo["heard"] = hear(f"hear-{redo['name']}", file, redo["lyrics"])
        engine.close()
    made = [redo for redo in redos if "file" in redo]
    for redo, measured in zip(made, measure(python, models, made, environment)):
        redo["measured"] = measured
    return {"song": song, "takes": takes, "redos": redos, "events": events, "log": (out / "engine.log").read_text()[-30000:],
            "files": {path.name: path.read_bytes() for path in out.glob("*.flac")}}


def measure(python: str, models: Path, redos: list[dict], environment: dict) -> list[dict]:
    """check_redo.py on each redo made: the change inside and outside the stretch, its loudness, and
    the words heard in it (the new word, for the changed line)."""
    if not redos:
        return []
    asked = [{"original": redo["source"], "redo": redo["file"], "start": redo["start"], "end": redo["end"], "language": "en", "words": redo["text"]}
             for redo in redos]
    run = subprocess.run([python, str(ENGINE / "check_redo.py"), json.dumps(asked), str(models)], capture_output=True, text=True, env=environment)
    found = [line for line in run.stdout.splitlines() if line.startswith("[")]
    return json.loads(found[-1]) if found else [{"failed": run.stderr[-3000:]}] * len(redos)


def write(folder: Path, result: dict) -> str:
    """The run's files into the folder: the takes and redos, every event, the engine's log, results.json,
    summary.txt (the table the notes quote) and listen.md (what a listener checks). Returns the summary."""
    (folder / "engine.log").write_text(result.get("log", ""))
    if "failed" in result and "takes" not in result:
        return f"The run failed before any take: {json.dumps(result['failed'])[:2000]}\nLog: {folder / 'engine.log'}"
    (folder / "events.jsonl").write_text("".join(json.dumps(event) + "\n" for event in result["events"]))
    for file_name, data in result["files"].items():
        (folder / file_name).write_bytes(data)
    takes = {take["name"]: take for take in result["takes"]}
    rows = []
    for redo in result["redos"]:
        take = takes[redo["take"]]
        before = take["heard"][redo["line"]]["sung"]
        after = redo["heard"][redo["line"]]["sung"] if redo.get("heard") else None
        others = [(was["sung"], now["sung"]) for index, (was, now) in enumerate(zip(take["heard"], redo["heard"])) if index != redo["line"]] \
            if redo.get("heard") else None
        rows.append({**{key: value for key, value in redo.items() if key not in ("lyrics", "caption", "lines", "heard", "source")},
                     "sung_before": before, "sung_after": after,
                     "lines_lost": sum(1 for was, now in others if was and not now) if others is not None else None,
                     "lines_gained": sum(1 for was, now in others if not was and now) if others is not None else None})
    (folder / "results.json").write_text(json.dumps({"song": result["song"], "takes": [{key: value for key, value in take.items() if key != "lines"} for take in result["takes"]], "redos": rows}, indent=1, ensure_ascii=False))
    summary = _summary(result["takes"], rows)
    (folder / "summary.txt").write_text(summary + "\n")
    (folder / "listen.md").write_text(_listening_guide(folder, result["takes"], rows))
    return summary


def _summary(takes: list[dict], rows: list[dict]) -> str:
    lines = ["Redo this line on a rented card: the laptop test's song with fewer copies, six seeds, each skipped line made again five ways (check_redo_lines.py)"]
    for take in takes:
        if "failed" in take:
            lines.append(f"{take['name']}: failed {json.dumps(take['failed'])[:300]}")
            continue
        heard = take["heard"] or []
        skipped = [line["text"] for line in heard if line["sung"] == 0]
        lines.append(f"{take['name']}: {take['length']:.0f} s in {take['seconds']} s; {len(skipped)} of {len(heard)} lines never sung"
                     + (": " + " / ".join(text[:40] for text in skipped) if skipped else "") + f"; {len([l for l in heard if l['sung'] >= 2])} sung twice or more"
                     + ("" if take["lines"] else "; the lines couldn't be timed"))
    made = [row for row in rows if "failed" not in row]
    lines += ["", "variant | redos | the line sung after | other lines lost, mean | other lines gained, mean | stretch s, mean | made in s, mean"]
    for variant, _, _ in VARIANTS:
        mine = [row for row in made if row["variant"] == variant]
        if not mine:
            continue
        heard_after = [row for row in mine if row["sung_after"] is not None]
        mean = lambda key: f"{sum(row[key] for row in heard_after) / len(heard_after):.1f}" if heard_after else "—"
        lines.append(" | ".join([variant, str(len(mine)), f"{sum(1 for row in heard_after if row['sung_after'])} of {len(heard_after)}",
                                 mean("lines_lost"), mean("lines_gained"), f"{sum(row['end'] - row['start'] for row in mine) / len(mine):.1f}",
                                 f"{sum(row['seconds'] for row in mine) / len(mine):.1f}"]))
    lines += ["", "redo | line | stretch s | made in s | sung before→after | lines lost | lines gained | change outside | change inside | loudness inside | words heard in the stretch | heard there"]
    for row in rows:
        measured = row.get("measured", {})
        if "failed" in row:
            lines.append(f"{row['name']} | failed {json.dumps(row['failed'])[:200]}")
            continue
        lines.append(" | ".join(str(value) for value in [
            row["name"], (row["text"] or "")[:40], f"{row['start']}–{row['end']}", row.get("seconds"),
            f"{row['sung_before']}→{row['sung_after']}", row["lines_lost"], row["lines_gained"],
            measured.get("change_outside"), measured.get("change_inside"), measured.get("loudness_inside"), measured.get("words_heard"),
            (measured.get("heard") or "")[:80]]))
    return "\n".join(lines)


def _listening_guide(folder: Path, takes: list[dict], rows: list[dict]) -> str:
    """For a listener's ears: every redo that sang its line, and the first that didn't, per way; at most twelve pairs."""
    def clock(seconds: float) -> str:
        return f"{int(seconds) // 60}:{int(seconds) % 60:02d}"

    made = [row for row in rows if "failed" not in row]
    chosen: list[dict] = []
    for variant, _, _ in VARIANTS:
        mine = [row for row in made if row["variant"] == variant]
        chosen += [row for row in mine if row["sung_after"]][:2] + [row for row in mine if not row["sung_after"]][:1]
    chosen = chosen[:12]
    lines = ["# Listen: the redone lines", "",
             f"The files are in this folder (`{folder}`). Each pair is a take and a redo of it: open both, "
             "listen to the same stretch in each, and answer the two questions in a few words per pair. The ways: "
             "*line* is the line's own stretch, *wide* the line with the lines beside it, *part* its whole verse or chorus; "
             "*keep* keeps the beat, *new* makes new music there.", ""]
    for number, row in enumerate(chosen, 1):
        take = next(take for take in takes if take["name"] == row["take"])
        from_second, to_second = max(0.0, row["start"] - 3), min(take["length"], row["end"] + 3)
        lines += [f"## Pair {number}: `{row['take']}.flac` → `{row['name']}.flac`",
                  f"- Way: {row['variant']}; the check says the line is {'sung' if row['sung_after'] else 'still not sung'}. "
                  f"Listen from {clock(from_second)} to {clock(to_second)} in both files.",
                  f"- The words there should include: “{row['text']}”",
                  "- 1. Are those words sung in the redo?",
                  "- 2. Can you hear where the new stretch starts and ends (a patch, a jump in the music or the voice)?", ""]
    return "\n".join(lines)
