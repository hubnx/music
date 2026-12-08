"""Do lit lyrics light on time? (approved 2026-11-18;
check_on_modal.py --lit-lyrics-check). Most songs are lit by the hearing's times (the engine's own timing isn't believed
on about half of them even at 24 GB), and no check had compared those with the singing: the line-timing check measured
against Whisper, which is the hearing itself. The truth here is people's labels.

On a 24 GB card:
1. JamendoLyrics MultiLang's 22 songs without a non-commercial term (9 English, 6 French, 5 Spanish, 2 German; license
   checked: docs/features/lyrics.md › Next), each line's start labeled by people (its first word's).
2. The method: lit_truth_measure.py (Demucs's voice, the MMS aligner over the whole song, the voice's onsets) against
   the labels. The brief's truth is MMS and the onset agreeing within 0.1 s; MMS alone is scored too (the smoke test,
   one song: MMS alone within 0.2 s on 51 of 58 lines, MMS with the onset found only 7). Trusted on our songs when a
   measure lands within 0.2 s of the label on at least 80% of lines.
3. The hearing, as the app runs it (hearing_variants.py: the engine's own Hearer, then the app's own line times from it,
   app/scripts/hearing-times.ts, on this Mac), against the labels: signed median, 90th percentile, per language.
4. If the method was trusted: our own 20 songs and their redone parts (check_redo_agreement.one_song, each part picked
   by the app's own code), the hearing and the engine's aligner against the trusted measure, whole takes and redone parts.
Also: the 11 takes in other languages, heard with transcripts kept, for the no-singing guard's runs of 3 (its bar: no
sung take under twice the line). Every transcript is kept.

The rule (set before the data): the hearing within 0.2 s at the median and 0.5 s at the 90th, on the benchmark and our
songs, and lit lyrics are on time. A steady lean (signed median beyond ±0.15 s, the spread otherwise within bounds): one
constant shift in one place, then re-measure. A wide spread: options to the maintainers. Only Python's own library here."""
from __future__ import annotations

import json
import statistics
import subprocess
from pathlib import Path

from check_hearing_repeatable import LANGUAGE_IDEAS
from check_redo_agreement import IDEAS, one_song
from check_redo_lines import READY_SECONDS, WAIT_SECONDS
from engine_conversation import Conversation
from music_engine.hearing import MATCHED_AT_LEAST

ENGINE = Path(__file__).resolve().parent
NEAR_SECONDS, NEAR_90TH_SECONDS, AGREE_SECONDS, TRUSTED_SHARE, LEAN_SECONDS = 0.2, 0.5, 0.1, 0.8, 0.15
LANGUAGES = {"English": "en", "French": "fr", "Spanish": "es", "German": "de"}


DATASET = "https://huggingface.co/datasets/jamendolyrics/jamendolyrics"


def fetch_bench(folder: Path, *, non_commercial: bool = False) -> tuple[list[dict], dict[str, bytes]]:
    """JamendoLyrics' songs without a non-commercial term, fetched once into `folder` (local/jamendo, never the repo):
    each song's lyrics, its people-labeled line starts and its audio. non_commercial: the other 57 instead, the held-out
    songs, for private measurement only and deleted once the numbers are kept (the license decision of
    2026-11-18: Songbrew is free and open source, with no ads or sales). A song whose labels don't pair with its sung
    lines one to one is left out, and said."""
    import csv
    import io
    import urllib.parse
    import urllib.request

    from music_engine.lyrics_heard import sung_lines

    def fetched(path: str, kind: str = "raw") -> bytes:
        target = folder / path.replace("/", "__")
        if not target.exists():
            folder.mkdir(parents=True, exist_ok=True)
            with urllib.request.urlopen(f"{DATASET}/{kind}/main/{urllib.parse.quote(path)}", timeout=120) as response:
                target.write_bytes(response.read())
        return target.read_bytes()

    bench, audio = [], {}
    for row in csv.DictReader(io.StringIO(fetched("JamendoLyrics.csv").decode("utf-8"))):
        if ("NC" in row["LicenseType"].upper()) != non_commercial or row["Language"] not in LANGUAGES:
            continue
        stem, code = row["Filepath"].removesuffix(".mp3"), LANGUAGES[row["Language"]]
        lyrics = fetched(f"lyrics/{stem}.txt").decode("utf-8")
        labels = [float(line["start_time"]) for line in csv.DictReader(io.StringIO(fetched(f"annotations/lines/{stem}.csv").decode("utf-8")))]
        if len(labels) != len(sung_lines(lyrics)):
            print(f"left out {stem}: {len(labels)} labeled lines against {len(sung_lines(lyrics))} sung")
            continue
        take = f"bench-{len(bench) + 1}"
        audio[take] = fetched(f"subsets/{code}/mp3/{row['Filepath']}", "resolve")
        bench.append({"take": take, "name": stem, "licence": row["LicenseType"], "language": code, "lyrics": lyrics, "labels": labels})
    return bench, audio


def trusted_starts(found: list[dict | None]) -> dict[str, list[float | None]]:
    """Each line's start by each measure: "with onset", where MMS and the onset agree (their mean), and "MMS alone"."""
    with_onset = [None if not item or item["onset"] is None or abs(item["onset"] - item["aligner"]) > AGREE_SECONDS
                  else (item["onset"] + item["aligner"]) / 2 for item in found]
    return {"with onset": with_onset, "MMS alone": [item["aligner"] if item else None for item in found]}


def method_check(bench: list[dict], truths: dict[str, list], language: str | None = None) -> dict[str, dict]:
    """Each measure against the people's labels, over one language's songs or all: lines it placed, and the share within
    NEAR_SECONDS. English decides whether it's trusted (2026-11-18); the rest are said beside it."""
    result = {}
    for measure in ("with onset", "MMS alone"):
        placed = near = 0
        for song in bench:
            if language and song["language"] != language:
                continue
            for label, start in zip(song["labels"], truths.get(song["take"], {}).get(measure, [])):
                if start is not None:
                    placed += 1
                    near += abs(start - label) <= NEAR_SECONDS
        result[measure] = {"placed": placed, "near": near, "trusted": placed > 0 and near >= TRUSTED_SHARE * placed}
    return result


def run(python: str, models: Path, out: Path, environment: dict, bench: list[dict], audio: dict[str, bytes], measure: list[str],
        held_out: bool = False) -> dict:
    """held_out: the benchmark alone, heard and measured, no songs of ours made (the guarded timer's confirmation)."""
    out.mkdir(parents=True, exist_ok=True)
    (out / "bench").mkdir(exist_ok=True)
    for song in bench:
        (out / "bench" / f"{song['take']}.mp3").write_bytes(audio[song["take"]])
        song["file"] = str(out / "bench" / f"{song['take']}.mp3")
    logs: dict[str, str] = {}

    def subprocess_json(name: str, command: list[str], payload: list[dict]) -> list[dict]:
        (out / f"{name}-in.json").write_text(json.dumps(payload))
        done = subprocess.run([*command, str(out / f"{name}-in.json"), str(out / f"{name}.json")], cwd=str(ENGINE), capture_output=True, text=True, env=environment)
        logs[name] = (done.stdout + done.stderr)[-20000:]
        return json.loads((out / f"{name}.json").read_text()) if (out / f"{name}.json").exists() else []

    hearing_command = [python, str(ENGINE / "hearing_variants.py"), str(models)]
    bench_heard = subprocess_json("bench-hearings", hearing_command,
                                  [{"take": song["take"], "file": song["file"], "lyrics": song["lyrics"], "language": song["language"],
                                    "copies": {"as made": song["file"]}} for song in bench])
    bench_truth = subprocess_json("bench-truth", [*measure, str(ENGINE / "lit_truth_measure.py")],
                                  [{"take": song["take"], "file": song["file"], "lyrics": song["lyrics"]} for song in bench])
    truths = {item["take"]: trusted_starts(item["starts"]) for item in bench_truth if "starts" in item}
    method = method_check(bench, truths)
    songs: list[dict] = []
    languages: list[dict] = []
    with open(out / "engine.log", "w") as log:
        engine = Conversation([python, "-m", "music_engine", "--models-folder", str(models)], cwd=str(ENGINE), env=environment, log=log)
        if engine.until("ready", "failed", seconds=READY_SECONDS)[-1]["event"] != "ready":
            return {"failed": "engine not ready", "log": (out / "engine.log").read_text(errors="replace"), "logs": logs}
        if not held_out and any(found["trusted"] for found in method.values()):  # step 4 only on a trusted method
            songs = [one_song(engine, out, f"song-{number}", idea, number * 101 + 61) for number, idea in enumerate(IDEAS, 1)]
        for number, idea in enumerate(() if held_out else LANGUAGE_IDEAS, 1):
            name, file = f"language-{number}", out / f"language-{number}.flac"
            engine.send(type="make_song", request_id=name, output_file=str(file), idea=idea, seed=number * 101 + 67, time_lines=False)
            events = engine.until("song_done", "failed", "cancelled", seconds=WAIT_SECONDS)
            text = next((event for event in events if event["event"] == "song_text"), {})
            if events[-1]["event"] == "song_done":
                languages.append({"take": name, "file": str(file), "lyrics": text.get("lyrics", ""), "language": text.get("language", ""),
                                  "copies": {"as made": str(file)}})
        engine.close()
    made = [song for song in songs if "failed" not in song]
    our_truth = subprocess_json("our-truth", [*measure, str(ENGINE / "lit_truth_measure.py")],
                                [{"take": take, "file": file, "lyrics": song["lyrics"]} for song in made
                                 for take, file in ((song["song"], song["file"]), (f"{song['song']}-redo", song["redo_file"]))])
    language_heard = subprocess_json("language-hearings", hearing_command, languages)
    transcripts = {path.stem: path.read_text() for path in (out / "transcripts").glob("*.json")} if (out / "transcripts").exists() else {}
    return {"bench": [{key: value for key, value in song.items() if key != "file"} for song in bench], "bench_heard": bench_heard,
            "bench_truth": bench_truth, "method": method, "songs": songs, "our_truth": our_truth, "language_heard": language_heard,
            "transcripts": transcripts, "log": (out / "engine.log").read_text(errors="replace"), "logs": logs}


# The guarded timer weighed for shipping (2026-11-18): MMS's line time where it lies within this of the
# shifted hearing's, else the shifted hearing's. Fixed before the held-out songs, from the best of three on the first 22.
GUARD_WINDOW_SECONDS = 1.5


def lit_later_seconds() -> float:
    """The app's own shift of lit lines (app/src/lyric-lines.ts › LIT_LATER_SECONDS), read from it, so it lives in one place."""
    import re

    found = re.search(r"LIT_LATER_SECONDS = ([0-9.]+)", (ENGINE.parent / "app" / "src" / "lyric-lines.ts").read_text())
    if not found:
        raise RuntimeError("LIT_LATER_SECONDS not found in app/src/lyric-lines.ts")
    return float(found.group(1))


def held_out_summary(result: dict, bench_times: dict[str, list]) -> str:
    """The guarded timer against people's labels on songs it hasn't seen, the shift alone beside it; English decides."""
    shift = lit_later_seconds()
    bench, truths = result["bench"], {item["take"]: trusted_starts(item["starts"]) for item in result["bench_truth"] if "starts" in item}
    counts = ", ".join(f"{sum(1 for song in bench if song['language'] == code)} {name}" for name, code in LANGUAGES.items())
    out = [f"held-out: {len(bench)} JamendoLyrics songs under a non-commercial license ({counts}), private measurement only; "
           f"the window fixed at {GUARD_WINDOW_SECONDS} s and the shift at {shift} s before the data"]
    verdict = None
    for name, code in [("English", "en"), ("every language", None), ("French", "fr"), ("Spanish", "es"), ("German", "de")]:
        shifted, guarded = [], []
        for song in bench:
            if code and song["language"] != code:
                continue
            mms = truths.get(song["take"], {}).get("MMS alone", [])
            for label, heard, aligned in zip(song["labels"], bench_times.get(song["take"], []), mms + [None] * len(song["labels"])):
                if not heard:
                    continue
                later = heard[0] + shift
                shifted.append((later, label))
                guarded.append((aligned if aligned is not None and abs(aligned - later) <= GUARD_WINDOW_SECONDS else later, label))
        small = "" if code in ("en", None) else " (a small sample)"
        line, found = judged(f"  {name}, the shift alone", shifted)
        out.append(line + small)
        line, found = judged(f"  {name}, the guarded timer", guarded)
        out.append(line + small)
        if code == "en":
            verdict = found.get("holds")
    out.append(f"\nby the rule set before the data (English decides): "
               f"{'the guarded timer holds on songs it had not seen: the shipping brief follows' if verdict else 'it does not hold: the shift stands alone'}")
    return "\n".join(out)


def percentile(values: list[float], share: float) -> float:
    ordered = sorted(values)
    return ordered[int(share * (len(ordered) - 1))]


def judged(name: str, pairs: list[tuple[float, float]]) -> tuple[str, dict]:
    """A timing against the truth: (timing, truth) pairs, said as signed median, 90th percentile and the rule's verdict."""
    if not pairs:
        return f"{name}: no lines", {}
    signed = [timing - truth for timing, truth in pairs]
    off = [abs(value) for value in signed]
    found = {"median": statistics.median(off), "90th": percentile(off, 0.9), "signed": statistics.median(signed), "lines": len(pairs)}
    holds = found["median"] <= NEAR_SECONDS and found["90th"] <= NEAR_90TH_SECONDS
    return (f"{name}: {len(pairs)} lines, off a median {found['median']:.2f} s, 90th percentile {found['90th']:.2f} s, signed median "
            f"{found['signed']:+.2f} s (late +); {sum(1 for value in off if value <= NEAR_SECONDS)} within {NEAR_SECONDS} s; "
            f"{'holds' if holds else 'does not hold'}"), found | {"holds": holds}


def summary(result: dict, bench_times: dict[str, list], our_times: list[dict]) -> str:
    """`bench_times`: hearing-times.ts on the benchmark's hearings ({take: [[start, end] or null]}); `our_times`:
    redo-times.ts on our songs (whole takes by the hearing alone, redone parts both ways)."""
    bench, truths = result["bench"], {item["take"]: trusted_starts(item["starts"]) for item in result["bench_truth"] if "starts" in item}
    counts = ", ".join(f"{sum(1 for song in bench if song['language'] == code)} {name}" for name, code in LANGUAGES.items())
    out = [f"benchmark: {len(bench)} JamendoLyrics songs ({counts})"]
    failed = [item["take"] for item in result["bench_truth"] if item.get("failed")]
    if failed:
        out.append(f"  the truth couldn't be measured on: {', '.join(failed)}")
    out.append("\nstep 2, the method against the people's labels (English decides):")
    by_language = {code: method_check(bench, truths, code) for code in LANGUAGES.values()}
    for measure in ("MMS alone", "with onset"):
        cells = []
        for name, code in LANGUAGES.items():
            found = by_language[code][measure]
            cells.append(f"{name} {found['near']} of {found['placed']} ({found['near'] / found['placed']:.0%})" if found["placed"] else f"{name} none")
        out.append(f"  {measure}: within {NEAR_SECONDS} s of the label: " + "; ".join(cells)
                   + f" — {'trusted' if by_language['en'][measure]['trusted'] else 'not trusted'} (English against {TRUSTED_SHARE:.0%})")
    out.append("\nstep 3, the hearing as the app lights the lines, against the people's labels:")
    verdicts = []
    for name, code in [("every language", None), *LANGUAGES.items()]:
        pairs = [(time[0], label) for song in bench if code is None or song["language"] == code
                 for label, time in zip(song["labels"], bench_times.get(song["take"], [])) if time]
        lines, found = judged(f"  {name}", pairs)
        out.append(lines + ("" if code in (None, "en") else " (a small sample)"))
        if code in (None, "en"):
            verdicts.append((name, found))
    # MMS alone when English trusts it, even if both pass, as it places far more lines (2026-11-18).
    trusted = [measure for measure in ("MMS alone", "with onset") if by_language["en"][measure]["trusted"]]
    if trusted and result["songs"]:
        measure = trusted[0]
        ours = {item["take"]: trusted_starts(item["starts"])[measure] for item in result["our_truth"] if "starts" in item}
        by_song = {entry["song"]: entry for entry in our_times}
        out.append(f"\nstep 4, our songs against {measure} (the method trusted):")
        whole_hearing, whole_engine, redo_hearing, redo_aligner = [], [], [], []
        for song in (song for song in result["songs"] if "failed" not in song):
            entry, truth, redone_truth = by_song.get(song["song"], {}), ours.get(song["song"], []), ours.get(f"{song['song']}-redo", [])
            for index, start in enumerate(truth):
                if start is None:
                    continue
                heard = (entry.get("whole_by_hearing") or [])[index:index + 1]
                if heard and heard[0]["start"] is not None:
                    whole_hearing.append((heard[0]["start"], start))
                engine = (song["lines"] or [])[index:index + 1]
                if engine and engine[0]["start"] is not None:
                    whole_engine.append((engine[0]["start"], start))
            stretch = song["stretch"]
            for index, start in enumerate(redone_truth):
                if start is None or not stretch["start"] <= start <= stretch["end"]:
                    continue
                for timing, into in (("redone_by_hearing", redo_hearing), ("redone_by_aligner", redo_aligner)):
                    found = (entry.get(timing) or [])[index:index + 1]
                    if found and found[0]["start"] is not None:
                        into.append((found[0]["start"], start))
        for name, pairs in (("whole takes, the hearing", whole_hearing), ("whole takes, the engine's aligner", whole_engine),
                            ("redone parts, the hearing", redo_hearing), ("redone parts, the aligner", redo_aligner)):
            lines, found = judged(f"  {name}", pairs)
            out.append(lines)
            if name == "whole takes, the hearing":
                verdicts.append(("our songs", found))
    elif not trusted:
        out.append("\nstep 4 not run: the method isn't trusted on the benchmark")
    # The rule, on the hearing: the benchmark (every language and English) and our songs.
    if verdicts and all(found for _, found in verdicts):
        if all(found["holds"] for _, found in verdicts):
            verdict = "lit lyrics are on time: the item closes"
        elif all(abs(found["signed"]) > LEAN_SECONDS and found["90th"] - abs(found["signed"]) <= NEAR_90TH_SECONDS for _, found in verdicts):
            leans = ", ".join(f"{name} {found['signed']:+.2f} s" for name, found in verdicts)
            verdict = f"a steady lean ({leans}): shift every line by it, one constant in one place, then re-measure"
        else:
            verdict = "a wide spread: options to the maintainers"
        if not any(name == "our songs" for name, _ in verdicts):
            verdict += " (on the benchmark alone: our songs weren't measured, and the rule asks for both)"
        out.append(f"\nby the rule set before the data: {verdict}")
    # The no-singing guard's runs of 3, on the other languages.
    phrases = sorted((row["phrases"], row["take"]) for row in result["language_heard"] if row.get("phrases") is not None)
    if phrases:
        out.append(f"\nthe no-singing guard's runs of 3, other languages: the lowest {', '.join(f'{value:.3f} {take}' for value, take in phrases[:4])}; "
                   f"{'none under twice the line: runs of 3 ship' if phrases[0][0] > 2 * MATCHED_AT_LEAST else 'one under twice the line: 5% of all matched words stays'}")
    return "\n".join(out)
