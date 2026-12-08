"""Which hearing gives the same answer twice without hearing more than was sung (approved
2026-11-18; check_on_modal.py --hearing-repeatable-check). One hearing of a take was one draw: the
same file heard in two engines differed by 3 to 5 lines on 5 of 20 takes (check_hearing_by_card.py).

On two 24 GB cards at once: 40 sung takes from the kept texts (plan: the first 20 as the first run, then the rest and the
first ones again with new seeds), and 10 of the first texts made with no singing. Each heard by hearing_variants.py, the
engine's own hearing with only its decoding varied, through four copies that sing exactly what the take sang (as made,
10 ms later, 10 ms earlier, 0.5 dB quieter):
- **as now**; **one temperature**, no fallback; **overlapping windows**, each 30 s window heard alone, 6 s overlapping,
  each line from the window that holds it whole (one pass, about 25% more decoding);
- **joined**: two copies' hearings, a line sung if either heard it (as made with 10 ms later, against 10 ms earlier with
  0.5 dB quieter), of either way.
Like with like: every way judged on one pair of two hearings a take; and where the lines that change sit against the
recognizer's own window edges (each hearing keeps where its windows began).
False hearing without leaning on the hearing: every line heard in a take with no singing, and every place the hearing put a
line where Demucs's voice is silent (voice_check.py: under 10% of its frames voiced).

The bar, set before the data: over the pairs, the guard flips on at most 1 in 20 and no pair is more than 2
lines apart; false hearing no higher than as now on both tests. The rule: overlapping windows ships if it meets the bar (one
pass); else joined at one temperature, if it does. Only Python's own library on this side."""
from __future__ import annotations

import json
import statistics
import subprocess
from pathlib import Path

from check_hearing_by_card import texts_from  # noqa: F401  (the local entrypoint reads the texts through it)
from check_redo_lines import READY_SECONDS, WAIT_SECONDS
from engine_conversation import Conversation
from music_engine.hearing import MATCHED_AT_LEAST, UNHEARD_AT_MOST

# A take with no singing is made from ACE-Step's own marker, as the app makes an instrumental (acestep_engine.py ›
# INSTRUMENTAL_LYRICS): with the song's lyrics passed and only the instrumental switch on, ACE-Step sang them (the first
# run, 2026-11-18: about 20 lines heard in each). It's heard against the song's lyrics all the same.
INSTRUMENTAL_LYRICS = "[Instrumental]"

ENGINE = Path(__file__).resolve().parent
SILENT_TAKES = 10
COPIES = ("as made", "10 ms later", "10 ms earlier", "0.5 dB quieter")
JOINED = (("as made", "10 ms later"), ("10 ms earlier", "0.5 dB quieter"))
VOICED_AT_LEAST = 0.1  # a place with fewer of its frames voiced is a line heard where no one sang
FLIPS_AT_MOST, COUNT_VARIES_AT_MOST = 1, 2
NEAR_EDGE_SECONDS = 1.0  # a line spanning a window edge, or this close to one, sits at it
# The confirming run's ways (2026-11-18): as now and the voice separated first, on the same fresh takes,
# so an easy batch shows as one. large-v3 is out (over twice the time, and it called a sung Korean take silent).
WAYS_HEARD = ("as now",)
VOICE_FIRST = "voice first"


def plan(texts: list[dict], sung: int, silent: int, *, languages: bool, fresh: int = 0) -> list[dict]:
    """`sung` takes, each text once (seed: number × 101, as the first run), then the first texts again with new seeds
    while more are asked than there are texts; `silent` takes of the first texts with no singing; the other languages'
    takes if asked. `fresh` moves every seed, for takes no earlier run has heard (the confirming run)."""
    takes = [{"take": f"song-{number}", "text": texts[(number - 1) % len(texts)], "silent": False,
              "seed": (number * 101 if number <= len(texts) else number * 101 + 13) + fresh} for number in range(1, sung + 1)]
    takes += [{"take": f"silent-{number}", "text": texts[number - 1], "silent": True, "seed": number * 101 + 7 + fresh} for number in range(1, silent + 1)]
    return takes + ([{"take": f"language-{number}", "idea": idea, "silent": False, "seed": number * 101 + 29 + fresh}
                     for number, idea in enumerate(LANGUAGE_IDEAS, 1)] if languages else [])


# Sung takes in the languages the 99 known-good takes lack (96 English, 2 Spanish, 1 Japanese), written by the engine from
# these ideas: the no-singing guard's matched words must not call any of them silent (2026-11-18: the
# matcher is weaker in some scripts). Scored for that guard only, never for repeatability.
LANGUAGE_IDEAS = ("une chanson pop en français sur l'été", "une ballade en français sur la mer",
                  "a K-pop song in Korean about friendship", "a Korean ballad about the first snow",
                  "a Mandarin Chinese pop song about going home", "a Mandarin Chinese ballad about the moon",
                  "an Arabic pop song about the sea", "an Arabic love song about the desert night",
                  "a Russian rock song about winter", "a Russian folk song about a river",
                  "a Japanese pop song about spring")


def run(python: str, models: Path, out: Path, environment: dict, planned: list[dict], measure: list[str]) -> dict:
    """The planned takes made; each heard every way through each copy; the places checked against the voice."""
    out.mkdir(parents=True, exist_ok=True)
    takes: list[dict] = []
    with open(out / "engine.log", "w") as log:
        engine = Conversation([python, "-m", "music_engine", "--models-folder", str(models)], cwd=str(ENGINE), env=environment, log=log)
        if engine.until("ready", "failed", seconds=READY_SECONDS)[-1]["event"] != "ready":
            return {"failed": "engine not ready", "log": (out / "engine.log").read_text(errors="replace")}
        for asked in planned:
            name, silent = asked["take"], asked["silent"]
            file = out / f"{name}.flac"
            if "idea" in asked:  # a take in another language, its lyrics written by the engine
                engine.send(type="make_song", request_id=name, output_file=str(file), idea=asked["idea"], seed=asked["seed"], time_lines=False)
            else:
                text = asked["text"]
                written = {key: text[key] for key in ("caption", "lyrics", "language", "bpm", "key", "time_signature")}
                engine.send(type="make_song", request_id=name, output_file=str(file), idea="", instrumental=silent, seed=asked["seed"],
                            text=written | ({"lyrics": INSTRUMENTAL_LYRICS} if silent else {}),
                            length_seconds=text["length_seconds"], time_lines=False)
            events = engine.until("song_done", "failed", "cancelled", seconds=WAIT_SECONDS)
            text = asked.get("text") or next((event for event in events if event["event"] == "song_text"), {})
            takes.append({"take": name, "silent": silent, "file": str(file), "lyrics": text.get("lyrics", ""), "language": text.get("language", "")}
                         | ({} if events[-1]["event"] == "song_done" else {"failed": events[-1].get("error") or events[-1]["event"]}))
        engine.close()
    # A take in another language is for the no-singing guard only: one copy, as made.
    made = [take | ({"copies": {COPIES[0]: take["file"]}} if take["take"].startswith("language") else {}) for take in takes if "failed" not in take]
    logs: dict[str, str] = {}

    def variants(takes: list[dict], name: str, ways: str, label: str = "") -> list[dict]:
        (out / f"{name}-in.json").write_text(json.dumps(takes))
        heard = subprocess.run([python, str(ENGINE / "hearing_variants.py"), str(models), str(out / f"{name}-in.json"), str(out / f"{name}.json"), ways, label],
                               cwd=str(ENGINE), capture_output=True, text=True, env=environment)
        logs[name] = (heard.stdout + heard.stderr)[-20000:]
        return json.loads((out / f"{name}.json").read_text()) if (out / f"{name}.json").exists() else []

    hearings = variants(made, "hearings", ",".join(WAYS_HEARD))
    # The voice of each copy (hearing_variants.py wrote the copies beside its output), separated, then heard as now.
    copies = {take["take"]: take.get("copies") or {copy: take["file"] if copy == COPIES[0] else str(out / "copies" / f"{take['take']} {copy}.flac")
                                                   for copy in COPIES} for take in made}
    (out / "voices-in.json").write_text(json.dumps([{"take": name, "copies": found} for name, found in copies.items()]))
    separated = subprocess.run([*measure, str(ENGINE / "voice_separate.py"), str(out / "voices-in.json"), str(out / "voices.json"), str(out / "voices")],
                               cwd=str(ENGINE), capture_output=True, text=True, env=environment)
    logs["voices"] = (separated.stdout + separated.stderr)[-20000:]
    voices = json.loads((out / "voices.json").read_text()) if (out / "voices.json").exists() else []
    by_take = {voice["take"]: voice for voice in voices}
    hearings += variants([take | {"copies": by_take[take["take"]]["copies"]} for take in made if by_take.get(take["take"], {}).get("copies")],
                         "hearings-voice", "as now", VOICE_FIRST)
    places: dict[str, set] = {}
    for row in hearings:
        for line in row.get("lines", []):
            places.setdefault(row["take"], set()).update((pass_["start"], pass_["end"]) for pass_ in line["passes"])
    files = {take["take"]: take["file"] for take in made}
    (out / "voice-in.json").write_text(json.dumps([{"take": take, "file": files[take], "places": sorted(found)} for take, found in places.items()
                                                    if take.startswith("song")]))
    voiced = subprocess.run([*measure, str(ENGINE / "voice_check.py"), str(out / "voice-in.json"), str(out / "voice.json")],
                            cwd=str(ENGINE), capture_output=True, text=True, env=environment)
    logs["voice check"] = (voiced.stdout + voiced.stderr)[-20000:]
    voice = json.loads((out / "voice.json").read_text()) if (out / "voice.json").exists() else []
    return {"takes": takes, "hearings": hearings, "voice": voice, "separations": [{key: value for key, value in item.items() if key != "copies"} for item in voices],
            "log": (out / "engine.log").read_text(errors="replace"), "logs": logs}


def joined(rows: list[dict]) -> dict | None:
    """Two hearings of a take joined: a line sung if either heard it, its places the first's that heard it (both hearings'
    would count one place twice); the guard as the engine's."""
    if any("lines" not in row for row in rows) or len({len(row["lines"]) for row in rows}) != 1:
        return None
    lines = []
    for index in range(len(rows[0]["lines"])):
        hearing = next((row["lines"][index] for row in rows if row["lines"][index]["sung"] > 0), rows[0]["lines"][index])
        lines.append({"sung": max(row["lines"][index]["sung"] for row in rows), "passes": hearing["passes"]})
    unheard = sum(1 for line in lines if line["sung"] == 0)
    return {"lines": lines, "guard": bool(lines) and unheard > UNHEARD_AT_MOST * len(lines)}


def summary(result: dict) -> str:
    hearings = result["hearings"]
    shares = {take["take"]: dict(zip(map(tuple, take["places"]), take.get("shares", []))) for take in result["voice"]}
    sung_takes = sorted({row["take"] for row in hearings if row["take"].startswith("song")}, key=lambda name: int(name.split("-")[1]))
    silent_takes = sorted({row["take"] for row in hearings if row["take"].startswith("silent")})

    def row_of(take: str, way: str, copy: str) -> dict | None:
        return next((row for row in hearings if row["take"] == take and row["way"] == way and row["copy"] == copy and "lines" in row), None)

    def hearings_of(take: str, name: str) -> list[dict]:
        """A way's hearings of a take, one per copy (or per joined pair)."""
        if name.startswith("joined"):
            base = name.removeprefix("joined, ")
            found = [joined([row_of(take, base, copy) for copy in pair]) if all(row_of(take, base, copy) for copy in pair) else None for pair in JOINED]
        else:
            found = [row_of(take, name, copy) for copy in COPIES]
        return [hearing for hearing in found if hearing]

    def compared(take: str, name: str) -> tuple[dict, dict] | None:
        """Like with like: one pair of two hearings a take. A single way's as made against 10 ms earlier, one from each of
        the joined way's pairs; a joined way's two joined hearings."""
        if name.startswith("joined"):
            found = hearings_of(take, name)
            return (found[0], found[1]) if len(found) == 2 else None
        pair = row_of(take, name, COPIES[0]), row_of(take, name, COPIES[2])
        return pair if all(pair) else None

    def sung(hearing: dict) -> int:
        return sum(1 for line in hearing["lines"] if line["sung"] > 0)

    def in_silence(take: str, hearing: dict) -> int:
        return sum(1 for line in hearing["lines"] for pass_ in line["passes"]
                   if shares.get(take, {}).get((pass_["start"], pass_["end"]), 1.0) < VOICED_AT_LEAST)

    ways = [*WAYS_HEARD, VOICE_FIRST]
    out = [f"{len(sung_takes)} sung takes and {len(silent_takes)} with no singing, all English; each way through {len(COPIES)} copies. "
           f"Like with like: one pair of two hearings a take"]
    measured = {}
    for way in ways:
        pairs = [pair for take in sung_takes if (pair := compared(take, way))]
        flips = sum(1 for one, other in pairs if one["guard"] != other["guard"])
        apart = sum(1 for one, other in pairs if abs(sung(one) - sung(other)) > COUNT_VARIES_AT_MOST)
        silent_heard = [sung(hearing) for take in silent_takes for hearing in hearings_of(take, way)]
        silence = [in_silence(take, hearing) for take in sung_takes for hearing in hearings_of(take, way)]
        guards = [hearing["guard"] for take in sung_takes for hearing in hearings_of(take, way)]
        seconds = [hearing["seconds"] for take in sung_takes for hearing in hearings_of(take, way) if hearing.get("seconds") is not None]
        measured[way] = {"pairs": len(pairs), "flips": flips, "apart": apart, "silent": statistics.mean(silent_heard) if silent_heard else None,
                         "silence": statistics.mean(silence) if silence else None, "seconds": statistics.median(seconds) if seconds else None}
        out.append(f"\n{way}: of {len(pairs)} pairs, the guard flips on {flips} ({flips / len(pairs):.0%}), more than {COUNT_VARIES_AT_MOST} lines apart on "
                   f"{apart} ({apart / len(pairs):.0%}); the guard fired on {sum(guards)} of {len(guards)} hearings; a hearing took a median "
                   f"{measured[way]['seconds']} s" if pairs else f"\n{way}: no pairs")
        out.append(f"  false hearing: lines heard in a take with no singing, {measured[way]['silent']:.2f} a hearing; places with no voice, "
                   f"{measured[way]['silence']:.2f} a hearing" if silent_heard and silence else "  false hearing: not measured")
    separations = result.get("separations", [])
    split = [value for item in separations for value in item.get("seconds", {}).values()]
    peaks = [item["peak_mb"] for item in separations if item.get("peak_mb")]
    if split:
        out.append(f"\nthe voice's separation on the card (an L4): a median {statistics.median(split):.1f} s a take, largest {max(split):.1f} s; "
                   f"peak card memory {max(peaks) if peaks else '?'} MB")
    # The no-singing guard's believable words (MATCHED_AT_LEAST): silent takes under it on every hearing, sung ones over it.
    for way in ways:
        silent_matched = [row["matched"] for row in hearings if row["take"].startswith("silent") and row["way"] == way and row.get("matched") is not None]
        sung_matched = [(row["matched"], row["take"]) for row in hearings
                        if row["take"].startswith(("song", "language")) and row["way"] == way and row.get("matched") is not None]
        if silent_matched and sung_matched:
            caught = sum(1 for value in silent_matched if value < MATCHED_AT_LEAST)
            low = sorted(sung_matched)[:3]
            out.append(f"no-singing guard at {MATCHED_AT_LEAST:.0%} matched words, {way}: silent hearings caught {caught} of {len(silent_matched)} "
                       f"(highest {max(silent_matched):.3f}); sung hearings under it {sum(1 for value, _ in sung_matched if value < MATCHED_AT_LEAST)} of "
                       f"{len(sung_matched)} (lowest {', '.join(f'{value:.3f} {take}' for value, take in low)})")
    languages = {}
    for take in result.get("takes", []):
        if take["take"].startswith("language") and "failed" not in take:
            values = [row["matched"] for row in hearings if row["take"] == take["take"] and row["way"] == "as now" and row.get("matched") is not None]
            if values:
                languages.setdefault(take["language"], []).append(min(values))
    if languages:
        out.append("other languages, as now, each take's lowest matched share: "
                   + "; ".join(f"{language} {', '.join(f'{value:.2f}' for value in values)}" for language, values in sorted(languages.items())))
    out += ["", edges(hearings, sung_takes, row_of)]
    today = measured["as now"]

    def meets(way: str) -> bool:
        found = measured[way]
        return (found["pairs"] > 0 and found["flips"] * 20 <= found["pairs"] and found["apart"] * 20 <= found["pairs"]
                and found["silent"] is not None and today["silent"] is not None and found["silent"] <= today["silent"]
                and found["silence"] is not None and today["silence"] is not None and found["silence"] <= today["silence"])
    # The rule for the confirming run, judged on its own: the voice first ships if it meets the bar, with
    # its cost limits (30 s on a Mac, after the take starts; the 8 GB gate) and the per-computer rule; else option C, and
    # repeatability closes.
    verdict = ("the voice first meets the bar: it ships with its cost limits and the per-computer rule" if meets(VOICE_FIRST)
               else "the voice first doesn't meet the bar: option C, and repeatability closes")
    out.append(f"\nby the rule set before the data: {verdict}")
    return "\n".join(out)


def edges(hearings: list[dict], sung_takes: list[str], row_of) -> str:
    """Where the lines that change between copies sit: in a copy that missed a line another copy heard, is the line at a
    window's edge (spanning one, or within NEAR_EDGE_SECONDS of one) more often than a line every copy heard?"""
    lines = []
    for way in ("as now", "one temperature"):
        changing = changing_near = steady = steady_near = 0
        for take in sung_takes:
            found = [row for row in (row_of(take, way, copy) for copy in COPIES) if row and row.get("windows") is not None]
            if len(found) < 2:
                continue
            for index in range(len(found[0]["lines"])):
                passes = next((row["lines"][index]["passes"] for row in found if row["lines"][index]["sung"] > 0 and row["lines"][index]["passes"]), None)
                if not passes:
                    continue
                start, end = passes[0]["start"], passes[0]["end"]
                heard = [row["lines"][index]["sung"] > 0 for row in found]
                for row, was_heard in zip(found, heard):
                    near = any(start - NEAR_EDGE_SECONDS <= edge <= end + NEAR_EDGE_SECONDS for edge in row["windows"] if edge > 0)
                    if all(heard):
                        steady, steady_near = steady + 1, steady_near + near
                    elif not was_heard:
                        changing, changing_near = changing + 1, changing_near + near
        if changing and steady:
            lines.append(f"window edges, {way}: a line missed by one copy but heard by another sat at an edge in {changing_near} of {changing} misses "
                         f"({changing_near / changing:.0%}); a line every copy heard, in {steady_near} of {steady} ({steady_near / steady:.0%})")
    return "\n".join(lines) or "window edges: not kept"
