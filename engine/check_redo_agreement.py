"""A Redo's two line timings compared on the app's own rules (2026-11-18: the truth measure decided
nothing, so the question closes on their agreement; check_on_modal.py --redo-agreement-check). On an 8 GB card a Redo's lyric timing
runs out of memory and the redone lines are timed from the hearing; whether that matches the aligner it replaces, over
songs whose times came from the hearing too (the engine's timing wasn't believed on 7 of 12 songs even at 24 GB).

On a 24 GB card, where both run: 20 songs from English ideas, each heard, its part picked as the app picks it
(app/scripts/redo-pick.ts, the app's own code run by Node on the card: the engine's times with the hearing filling the
rest, then the second part with a stretch), made again keeping its beat, the redone take timed and heard. Then, on this
Mac, app/scripts/redo-times.ts times the redone lines both ways as the app does (by the aligner where it ran; by the
hearing, as on an 8 GB card).

The bar, set before the data: the two within 0.2 s at the median and 0.5 s at the 90th percentile; then the 8 GB
out-of-memory needs no fix for Redo. Otherwise the numbers go to the maintainers to decide.

Also (2026-11-18): 10 takes made with no singing, four copies each, and every take heard here, heard
again by hearing_variants.py with its transcripts kept and scored for the no-singing guard's two measures: all the
lyrics' words matched (hearing.py › matched_share), and only those in runs of 3. Runs of 3 ship only if, here, the silent
side's highest is under half the guard's line and the sung side's lowest over twice it. Only Python's own library here."""
from __future__ import annotations

import json
import statistics
import subprocess
from pathlib import Path

from check_hearing_repeatable import INSTRUMENTAL_LYRICS
from check_redo_lines import READY_SECONDS, WAIT_SECONDS
from check_redo_truth import IDEAS as TRUTH_IDEAS
from engine_conversation import Conversation
from music_engine.hearing import MATCHED_AT_LEAST

ENGINE = Path(__file__).resolve().parent
PICKER = Path("/root/app/scripts/redo-pick.ts")
IDEAS = TRUTH_IDEAS + ("a pop punk song about summer camp", "a soul ballad about a rainy city", "an indie folk song about an old house",
                       "a dance-pop anthem about Friday night", "a blues song about a broken-down car", "a country song about a small town fair",
                       "an electro-pop song about neon lights", "a lullaby about the stars")
NEAR_SECONDS, NEAR_90TH_SECONDS = 0.2, 0.5


def run(python: str, models: Path, out: Path, environment: dict, ideas: tuple[str, ...], silent_texts: list[dict]) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    songs: list[dict] = []
    silent: list[dict] = []
    with open(out / "engine.log", "w") as log:
        engine = Conversation([python, "-m", "music_engine", "--models-folder", str(models)], cwd=str(ENGINE), env=environment, log=log)
        if engine.until("ready", "failed", seconds=READY_SECONDS)[-1]["event"] != "ready":
            return {"failed": "engine not ready", "log": (out / "engine.log").read_text(errors="replace")}
        for number, idea in enumerate(ideas, 1):
            songs.append(one_song(engine, out, f"song-{number}", idea, number * 101 + 53))
        for number, text in enumerate(silent_texts, 1):
            name, file = f"silent-{number}", out / f"silent-{number}.flac"
            written = {key: text[key] for key in ("caption", "language", "bpm", "key", "time_signature")} | {"lyrics": INSTRUMENTAL_LYRICS}
            engine.send(type="make_song", request_id=name, output_file=str(file), idea="", instrumental=True, seed=number * 101 + 59,
                        text=written, length_seconds=text["length_seconds"], time_lines=False)
            done = engine.until("song_done", "failed", "cancelled", seconds=WAIT_SECONDS)[-1]
            silent.append({"take": name, "file": str(file), "lyrics": text["lyrics"], "language": text["language"]}
                          | ({} if done["event"] == "song_done" else {"failed": done.get("error") or done["event"]}))
        engine.close()
    # Every take heard again in this process, transcripts kept: the songs and their redos through one copy, the silent four.
    heard_takes = [take for song in songs if "failed" not in song for take in (
        {"take": song["song"], "file": song["file"], "lyrics": song["lyrics"], "language": song["language"], "copies": {"as made": song["file"]}},
        {"take": f"{song['song']}-redo", "file": song["redo_file"], "lyrics": song["lyrics"], "language": song["language"],
         "copies": {"as made": song["redo_file"]}})]
    heard_takes += [take for take in silent if "failed" not in take]
    (out / "hearings-in.json").write_text(json.dumps(heard_takes))
    heard = subprocess.run([python, str(ENGINE / "hearing_variants.py"), str(models), str(out / "hearings-in.json"), str(out / "hearings.json"), "as now"],
                           cwd=str(ENGINE), capture_output=True, text=True, env=environment)
    hearings = json.loads((out / "hearings.json").read_text()) if (out / "hearings.json").exists() else []
    transcripts = {path.stem: path.read_text() for path in (out / "transcripts").glob("*.json")}
    return {"songs": songs, "silent": silent, "hearings": hearings, "transcripts": transcripts,
            "log": (out / "engine.log").read_text(errors="replace"), "hearing_log": (heard.stdout + heard.stderr)[-20000:]}


def one_song(engine: Conversation, out: Path, name: str, idea: str, seed: int) -> dict:
    """A song made and heard, its part picked by the app's own code, made again, and the redone take timed and heard."""
    file = out / f"{name}.flac"
    engine.send(type="make_song", request_id=name, output_file=str(file), idea=idea, seed=seed)
    events = engine.until("song_done", "failed", "cancelled", seconds=WAIT_SECONDS)
    if events[-1]["event"] != "song_done":
        return {"song": name, "failed": events[-1].get("error") or events[-1]["event"]}
    text = next(event for event in events if event["event"] == "song_text")
    length = events[-1]["length_seconds"]
    lines = engine.until("song_lines", seconds=WAIT_SECONDS)[-1].get("lines")
    heard = hear(engine, f"{name}-hear", file, text)
    (out / f"{name}-pick.json").write_text(json.dumps({"lyrics": text["lyrics"], "lines": lines, "heard": heard, "length": length}))
    picked = subprocess.run(["node", str(PICKER), str(out / f"{name}-pick.json")], capture_output=True, text=True)
    part = json.loads(picked.stdout)["part"] if picked.returncode == 0 and picked.stdout.strip() else None
    if not part:
        return {"song": name, "failed": f"no part to make again: {picked.stderr[-500:]}"}
    redo = out / f"{name}-redo.flac"
    engine.send(type="redo_part", request_id=f"{name}-redo", output_file=str(redo), source_file=str(file), caption=text["caption"],
                lyrics=text["lyrics"], language=text["language"], bpm=text["bpm"], key=text["key"] or "", time_signature=text["time_signature"] or "",
                length_seconds=length, start=part["start"], end=part["end"], mode="keep_beat")
    done = engine.until("song_done", "failed", "cancelled", seconds=WAIT_SECONDS)
    if done[-1]["event"] != "song_done":
        return {"song": name, "failed": f"redo: {done[-1].get('error') or done[-1]['event']}"}
    redone_lines = engine.until("song_lines", seconds=WAIT_SECONDS)[-1].get("lines")
    return {"song": name, "idea": idea, "language": text["language"], "lyrics": text["lyrics"], "file": str(file), "redo_file": str(redo),
            "part": part["name"], "stretch": {"start": part["start"], "end": part["end"]}, "lines": lines, "heard": heard,
            "redone_lines": redone_lines, "redone_heard": hear(engine, f"{name}-redo-hear", redo, text)}


def hear(engine: Conversation, request_id: str, file: Path, text: dict) -> list[dict] | None:
    engine.send(type="hear", request_id=request_id, file=str(file), lyrics=text["lyrics"], language=text["language"])
    heard = engine.until("song_heard", seconds=WAIT_SECONDS)[-1]
    return heard.get("lines") or heard.get("unmarked_lines")


def percentile(values: list[float], share: float) -> float:
    ordered = sorted(values)
    return ordered[int(share * (len(ordered) - 1))]


def summary(result: dict, timed: list[dict]) -> str:
    """`timed`: redo-times.ts's output, per song: the redone lines by the aligner and by the hearing, as the app sets them."""
    songs = [song for song in result["songs"] if "failed" not in song]
    by_song = {entry["song"]: entry for entry in timed}
    out = [f"{len(songs)} of {len(result['songs'])} songs with a part made again (languages written: {', '.join(sorted({s['language'] for s in songs}))}); "
           f"{sum(1 for song in songs if not song['lines'])} of them timed by the hearing alone, the engine's timing not believed"]
    out += [f"  {song['song']}: {song['failed']}" for song in result["songs"] if "failed" in song]
    gaps = []
    for song in songs:
        entry = by_song[song["song"]]
        aligner, hearing = entry["redone_by_aligner"] or [], entry["redone_by_hearing"] or []
        stretch = song["stretch"]
        for index, (one, other) in enumerate(zip(aligner, hearing)):
            inside = [time for time in (one["start"], other["start"]) if time is not None]
            if one["start"] is None or other["start"] is None or not any(stretch["start"] <= time <= stretch["end"] for time in inside):
                continue
            gaps.append({"song": song["song"], "line": index + 1, "aligner": one["start"], "hearing": other["start"], "apart": abs(one["start"] - other["start"])})
    if gaps:
        apart = [gap["apart"] for gap in gaps]
        holds = statistics.median(apart) < NEAR_SECONDS and percentile(apart, 0.9) < NEAR_90TH_SECONDS
        out.append(f"\nredone lines timed both ways: {len(gaps)} in {len({gap['song'] for gap in gaps})} songs; apart a median {statistics.median(apart):.2f} s, "
                   f"90th percentile {percentile(apart, 0.9):.2f} s, largest {max(apart):.2f} s; {sum(1 for value in apart if value <= NEAR_SECONDS)} within {NEAR_SECONDS} s")
        out.append(f"by the bar set before the data: {'it holds: the 8 GB out-of-memory needs no fix for Redo' if holds else 'it does not hold: the numbers to the maintainers'}")
        out += [f"  {gap['song']} line {gap['line']}: aligner {gap['aligner']}, hearing {gap['hearing']}" for gap in sorted(gaps, key=lambda gap: -gap["apart"])[:5]]
    else:
        out.append("\nno redone line timed both ways")
    # The no-singing guard's two measures, on every hearing here.
    hearings = [row for row in result["hearings"] if "lines" in row]
    for measure, label in (("matched", "all the lyrics' words matched"), ("phrases", "only in runs of 3")):
        silent = [row[measure] for row in hearings if row["take"].startswith("silent") and row.get(measure) is not None]
        sung = sorted((row[measure], row["take"]) for row in hearings if not row["take"].startswith("silent") and row.get(measure) is not None)
        if silent and sung:
            out.append(f"\nthe no-singing measure, {label}: silent hearings highest {max(silent):.3f} ({len(silent)}); sung lowest "
                       f"{', '.join(f'{value:.3f} {take}' for value, take in sung[:3])} ({len(sung)})")
    phrases_silent = [row["phrases"] for row in hearings if row["take"].startswith("silent") and row.get("phrases") is not None]
    phrases_sung = [row["phrases"] for row in hearings if not row["take"].startswith("silent") and row.get("phrases") is not None]
    if phrases_silent and phrases_sung:
        ships = max(phrases_silent) < MATCHED_AT_LEAST / 2 and min(phrases_sung) > 2 * MATCHED_AT_LEAST
        out.append(f"runs of 3 at the {MATCHED_AT_LEAST:.0%} line: {'ships (silent under half, sung over twice)' if ships else 'does not ship: 5% of all matched words stays'}")
    return "\n".join(out)
