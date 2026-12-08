"""Which of a Redo's two line timings is nearer the singing (approved
with amendments, 2026-11-18; check_on_modal.py --redo-truth-check). On an 8 GB card a Redo's lyric timing runs out of
memory, so the app times the redone lines from the take's hearing; on a card where both run, the two were a median
0.40 s apart (check_redo_timing.py). Here, on a 24 GB card, both run, and a third measure says where each line starts:
redo_truth_measure.py (Demucs's voice, the MMS aligner over the whole part, the voice's own onsets), in its own
environment, never the engine's.

Twelve songs from English ideas, each with a part made again keeping its beat. For each, kept: the whole take's line
times (the engine's) and hearing, the redone take's line times and hearing, and the part's stretch. Then
check_redo_truth.summary on this Mac, after app/scripts/redo-times.ts has timed the redone lines as the app does, both
ways (electron/line-times.ts › redoneLineTimes, linesTimedByHearing). Only Python's own library on this side."""
from __future__ import annotations

import json
import statistics
import subprocess
from pathlib import Path

from check_redo_lines import READY_SECONDS, WAIT_SECONDS, chosen_section
from check_redo_timing import IDEAS as FIRST_IDEAS
from engine_conversation import Conversation

ENGINE = Path(__file__).resolve().parent
IDEAS = FIRST_IDEAS + ("a reggae song about a lazy Sunday", "a jazzy lounge song about city lights at night", "a folk song about a long train ride home",
                       "a punk song about skipping school", "an R&B slow jam about a first date", "a gospel song about hope after a storm")
AGREE_SECONDS = 0.1  # (a) and (b) this close: the line's start is known (the brief, step 3)
NEAR_SECONDS = 0.2  # a timing within this of the truth at the median holds (the decision rule), and the whole takes' check
NEAR_90TH_SECONDS = 0.5  # and within this at the 90th percentile
TRUSTED_SHARE = 0.8  # the method check: of whole-take lines both timings agree on, at least this share near both (step 5)


def run(python: str, models: Path, out: Path, environment: dict, measure: list[str]) -> dict:
    """The takes and their redos made and heard; then each part's truth measured by `measure` (a command taking the
    input and output files)."""
    out.mkdir(parents=True, exist_ok=True)
    songs: list[dict] = []
    with open(out / "engine.log", "w") as log:
        engine = Conversation([python, "-m", "music_engine", "--models-folder", str(models)], cwd=str(ENGINE), env=environment, log=log)
        if engine.until("ready", "failed", seconds=READY_SECONDS)[-1]["event"] != "ready":
            return {"failed": "engine not ready", "log": (out / "engine.log").read_text(errors="replace")}
        for number, idea in enumerate(IDEAS, 1):
            name, file = f"song-{number}", out / f"song-{number}.flac"
            engine.send(type="make_song", request_id=name, output_file=str(file), idea=idea, seed=number * 101)
            events = engine.until("song_done", "failed", "cancelled", seconds=WAIT_SECONDS)
            if events[-1]["event"] != "song_done":
                songs.append({"song": name, "failed": events[-1].get("error") or events[-1]["event"]})
                continue
            text = next(event for event in events if event["event"] == "song_text")
            length = events[-1]["length_seconds"]
            lines = engine.until("song_lines", seconds=WAIT_SECONDS)[-1].get("lines") or []
            heard = hear(engine, f"{name}-hear", file, text)
            part = chosen_section(text["lyrics"], lines, length)
            if not part:
                songs.append({"song": name, "failed": "no part with two timed lines"})
                continue
            start, end, _, part_name, numbers = part
            redo = out / f"{name}-redo.flac"
            engine.send(type="redo_part", request_id=f"{name}-redo", output_file=str(redo), source_file=str(file), caption=text["caption"],
                        lyrics=text["lyrics"], language=text["language"], bpm=text["bpm"], key=text["key"] or "", time_signature=text["time_signature"] or "",
                        length_seconds=length, start=start, end=end, mode="keep_beat")
            done = engine.until("song_done", "failed", "cancelled", seconds=WAIT_SECONDS)
            if done[-1]["event"] != "song_done":
                songs.append({"song": name, "failed": f"redo: {done[-1].get('error') or done[-1]['event']}"})
                continue
            redone_lines = engine.until("song_lines", seconds=WAIT_SECONDS)[-1].get("lines")
            songs.append({"song": name, "idea": idea, "language": text["language"], "part": part_name, "stretch": {"start": start, "end": end},
                          "numbers": numbers, "lines": lines, "heard": heard, "redone_lines": redone_lines,
                          "redone_heard": hear(engine, f"{name}-redo-hear", redo, text)})
        engine.close()
    parts = [{"take": f"{song['song']}{suffix}", "file": str(out / f"{song['song']}{suffix}.flac"), "start": song["stretch"]["start"],
              "end": song["stretch"]["end"], "lines": [[number, song["lines"][number]["text"]] for number in song["numbers"] if number < len(song["lines"])]}
             for song in songs if "failed" not in song for suffix in ("", "-redo")]
    (out / "truth-in.json").write_text(json.dumps(parts))
    measured = subprocess.run([*measure, str(out / "truth-in.json"), str(out / "truth-out.json")], capture_output=True, text=True, env=environment)
    truth = json.loads((out / "truth-out.json").read_text()) if (out / "truth-out.json").exists() else None
    return {"songs": songs, "truth": truth, "log": (out / "engine.log").read_text(errors="replace"),
            "measure_log": (measured.stdout + measured.stderr)[-20000:], "measure_code": measured.returncode}


def hear(engine: Conversation, request_id: str, file: Path, text: dict) -> list[dict] | None:
    engine.send(type="hear", request_id=request_id, file=str(file), lyrics=text["lyrics"], language=text["language"])
    return engine.until("song_heard", seconds=WAIT_SECONDS)[-1].get("lines")


def percentile(values: list[float], share: float) -> float:
    ordered = sorted(values)
    return ordered[int(share * (len(ordered) - 1))]


def summary(result: dict, timed: list[dict]) -> str:
    """`timed`: redo-times.ts's output, per song: the whole take's times by the hearing alone, and the redone take's by
    the aligner and by the hearing, as the app sets them."""
    truth = {part["take"]: part for part in result["truth"] or []}
    songs = [song for song in result["songs"] if "failed" not in song]
    by_song = {entry["song"]: entry for entry in timed}
    out = [f"{len(songs)} of {len(result['songs'])} songs with a part made again, all from English ideas "
           f"(languages written: {', '.join(sorted({song['language'] for song in songs}))})"]
    failed_parts = [take for take, part in truth.items() if part.get("failed")]
    if failed_parts:
        out.append(f"the truth couldn't be measured for: {', '.join(failed_parts)}")

    def known(take: str, number: int) -> float | None:
        starts = truth.get(take, {}).get("starts", {}).get(str(number))
        if not starts or starts["onset"] is None or abs(starts["onset"] - starts["aligner"]) > AGREE_SECONDS:
            return None
        return (starts["onset"] + starts["aligner"]) / 2

    # Step 5, first: on the whole takes, the lines both timings agree on: is the truth near both?
    agreed = near_both = with_truth = 0
    for song in songs:
        hearing_whole = by_song[song["song"]]["whole_by_hearing"]
        for number in song["numbers"]:
            engine_time = song["lines"][number]["start"] if number < len(song["lines"]) else None
            heard_time = hearing_whole[number]["start"] if hearing_whole and number < len(hearing_whole) else None
            if engine_time is None or heard_time is None or abs(engine_time - heard_time) > NEAR_SECONDS:
                continue
            agreed += 1
            value = known(song["song"], number)
            with_truth += value is not None
            near_both += value is not None and abs(value - engine_time) <= NEAR_SECONDS and abs(value - heard_time) <= NEAR_SECONDS
    trusted = agreed and near_both >= TRUSTED_SHARE * agreed
    out.append(f"\nthe method on the whole takes: of {agreed} part lines both timings agree on (within {NEAR_SECONDS} s), the truth was found for "
               f"{with_truth} and lands within {NEAR_SECONDS} s of both for {near_both} ({near_both / agreed:.0%} against the {TRUSTED_SHARE:.0%} needed): "
               f"{'trusted' if trusted else 'NOT TRUSTED, so the numbers below decide nothing'}" if agreed else "\nthe method on the whole takes: no lines to check it on")

    # Steps 3 and 4: the redone parts.
    rows = []
    for song in songs:
        entry = by_song[song["song"]]
        for number in song["numbers"]:
            aligner = entry["redone_by_aligner"][number]["start"] if entry["redone_by_aligner"] and number < len(entry["redone_by_aligner"]) else None
            hearing = entry["redone_by_hearing"][number]["start"] if entry["redone_by_hearing"] and number < len(entry["redone_by_hearing"]) else None
            rows.append({"song": song["song"], "line": number + 1, "aligner": aligner, "hearing": hearing, "truth": known(f"{song['song']}-redo", number)})
    both = [row for row in rows if row["aligner"] is not None and row["hearing"] is not None]
    kept = [row for row in both if row["truth"] is not None]
    left = [row for row in both if row["truth"] is None]
    out.append(f"\nredone part lines timed both ways: {len(both)} (of {len(rows)}); the truth found for {len(kept)}, left out {len(left)} "
               f"({len(left) / len(both):.0%})" if both else "\nno redone line timed both ways")
    if kept and left:
        gap = lambda group: statistics.median(abs(row["aligner"] - row["hearing"]) for row in group)  # noqa: E731
        out.append(f"the aligner against the hearing, median: {gap(kept):.2f} s on the lines kept, {gap(left):.2f} s on those left out"
                   + (" (the kept lines are the easy ones: the truth flatters both)" if gap(kept) < 0.5 * gap(left) else ""))
    verdicts = {}
    for way in ("aligner", "hearing"):
        if not kept:
            break
        signed = [row[way] - row["truth"] for row in kept]
        off = [abs(value) for value in signed]
        holds = statistics.median(off) <= NEAR_SECONDS and percentile(off, 0.9) <= NEAR_90TH_SECONDS
        verdicts[way] = holds
        out.append(f"{way}'s times against the truth, {len(kept)} lines: median {statistics.median(off):.2f} s, 90th percentile {percentile(off, 0.9):.2f} s, "
                   f"largest {max(off):.2f} s; signed median {statistics.median(signed):+.2f} s (late +); {'HOLDS' if holds else 'does not hold'}")
    if kept:
        nearer = sum(1 for row in kept if abs(row["aligner"] - row["truth"]) < abs(row["hearing"] - row["truth"]))
        out.append(f"the aligner nearer on {nearer} of {len(kept)} lines, the hearing on {len(kept) - nearer}")
        table = {(False, True): "only the hearing's times hold: the aligner is wrong on redone parts on every card of 16 GB or more; fix it (a steady offset first) or time redone parts by the hearing everywhere",
                 (True, False): "only the aligner's times hold: the fallback is wrong on 8 GB cards; free memory for the redo's timing, or correct the fallback",
                 (True, True): "both hold: the backlog line closes",
                 (False, False): "neither holds: the options go to the maintainers"}
        out.append(f"by the rule set before the data: {table[(verdicts['aligner'], verdicts['hearing'])]}" + ("" if trusted else " (but the method isn't trusted)"))
    out.append("\nline by line (redone parts): song line | aligner | hearing | truth")
    out += [f"{row['song']} {row['line']} | {row['aligner']} | {row['hearing']} | {None if row['truth'] is None else round(row['truth'], 2)}" for row in rows]
    return "\n".join(out)
