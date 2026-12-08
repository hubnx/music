"""Whether memory grows song after song on the smallest card the app supports, and what the setup holds on disk
(check_on_modal.py --memory-growth; docs/features/making-songs.md, first-run.md). A rival fixed a growth of 5.7 GB a
song on cards of 8 GB or less (Remiqora 0.6.0); the beta's Windows testers would meet ours first. The engine acts as
a card of a given size (MAX_CUDA_VRAM: 8, 12, 16 GB) and makes ten songs in a row as the app asks for them: each
made, then heard, then, with extras, the best take first's one extra take made in the background and heard, the next
song only after; then a Redo of a part and Fix this line as the app asks it (the take's own sung copy). For each, the card's memory at its peak
(nvidia-smi read every half second: the engine is the card's only process) and after, and the engine's own memory
on the computer (its resident set). Only Python's own library on this side."""
from __future__ import annotations

import re
import subprocess
import threading
import time
from pathlib import Path

from engine_conversation import Conversation
from music_engine.line_times import line_times

ENGINE = Path(__file__).resolve().parent
SONGS = 10
READY_SECONDS = 30 * 60  # the first start downloads the models
WAIT_SECONDS = 15 * 60


def card_memory_mb() -> int:
    return int(subprocess.run(["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
                              capture_output=True, text=True, check=True).stdout.split()[0])


def resident_mb(pid: int) -> int:
    for line in Path(f"/proc/{pid}/status").read_text().splitlines():
        if line.startswith("VmRSS:"):
            return int(line.split()[1]) // 1024
    return 0


class Peak:
    """The card's highest memory in use since the last read, sampled every half second on a thread."""

    def __init__(self) -> None:
        self.highest = 0
        self.stopped = threading.Event()
        threading.Thread(target=self._sample, daemon=True).start()

    def _sample(self) -> None:
        while not self.stopped.wait(0.5):
            try:
                self.highest = max(self.highest, card_memory_mb())
            except (subprocess.CalledProcessError, ValueError):
                pass

    def read(self) -> int:
        highest, self.highest = max(self.highest, card_memory_mb()), 0
        return highest


def run(python: str, models: Path, out: Path, environment: dict, ideas: list[str], *, extras: bool) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    rows: list[dict] = []
    peak = Peak()
    with open(out / "engine.log", "w") as log:
        engine = Conversation([python, "-m", "music_engine", "--models-folder", str(models)], cwd=str(ENGINE), env=environment, log=log)
        ready = engine.until("ready", "failed", seconds=READY_SECONDS)[-1]
        if ready["event"] != "ready":
            return {"failed": ready, "log": (out / "engine.log").read_text()[-30000:]}
        rows.append({"after": "ready", "peak_mb": peak.read(), "card_mb": card_memory_mb(), "engine_mb": resident_mb(engine.process.pid)})

        read_to = 0  # how much of the engine's log the steps before have read

        def logged_since() -> str:
            """The engine's log since the step before: this step's, so each song's timing and hearing say why."""
            nonlocal read_to
            text = (out / "engine.log").read_text(errors="replace")
            part, read_to = text[read_to:], len(text)
            return part

        def step(name: str, request: dict, text: dict | None = None) -> dict | None:
            """One request made and heard, as the app does; its row kept, with its hearing and the engine's line times (the
            release gate counts both: an 8 GB card's timing failing on every song left Fix this line with no gap to fill,
            2026-11-18); the take's text, or None when it failed."""
            started = time.monotonic()
            engine.send(**request)
            events = engine.until("song_done", "failed", "cancelled", seconds=WAIT_SECONDS)
            if events[-1]["event"] != "song_done":
                rows.append({"after": name, "failed": events[-1]})
                return None
            text = next((event for event in events if event["event"] == "song_text"), text)
            engine.send(type="hear", request_id=request["request_id"], file=request["output_file"], lyrics=text["lyrics"], language=text["language"])
            after = engine.until("song_heard", seconds=WAIT_SECONDS)  # after its line times, as the app's take is
            lines = next((event["lines"] for event in events + after if event["event"] == "song_lines"), None)
            heard = after[-1] if after and after[-1]["event"] == "song_heard" else {}
            rows.append({"after": name, "seconds": round(time.monotonic() - started, 1), "peak_mb": peak.read(), "card_mb": card_memory_mb(),
                         "engine_mb": resident_mb(engine.process.pid), **outcomes(request, lines, heard, logged_since())})
            return {**text, "length_seconds": events[-1]["length_seconds"], "lines": lines, "heard": heard.get("lines")}

        last: tuple[str, dict] | None = None
        made: list[tuple[str, dict]] = []  # every song, for Fix this line to find one that sings a line twice
        for number in range(1, SONGS + 1):
            request_id = f"song-{number}"
            # Seeded, so every card size and every version makes the same songs and their hearings compare (2026-11-18).
            text = step(request_id, {"type": "make_song", "request_id": request_id, "output_file": str(out / f"{request_id}.flac"),
                                     "idea": ideas[(number - 1) % len(ideas)], "seed": number * 101})
            if text is None:
                break
            last = (str(out / f"{request_id}.flac"), text)
            made.append(last)
            if extras:  # the best take first: another take of the same words, no lyric timing, heard
                words = {field: text[field] for field in ("caption", "lyrics", "language", "bpm", "key", "time_signature")}
                step(f"{request_id} extra", {"type": "make_song", "request_id": f"{request_id}-extra", "output_file": str(out / f"{request_id}-extra.flac"),
                                             "idea": "", "text": words, "length_seconds": text["length_seconds"], "time_lines": False,
                                             "seed": number * 101 + 1}, text)
        if last:  # a Redo of a part, then Fix this line as the app asks it (fix_line: the take's own sung copy)
            source, text = last
            common = {"type": "redo_part", "source_file": source, "caption": text["caption"], "lyrics": text["lyrics"], "language": text["language"],
                      "bpm": text["bpm"], "key": text["key"] or "", "time_signature": text["time_signature"] or "",
                      "length_seconds": text["length_seconds"], "start": 20.0, "end": 30.0, "mode": "keep_beat"}
            step("redo", {**common, "request_id": "redo", "output_file": str(out / "redo.flac")}, text)
            # The latest song that sings a line twice, its line times and hearing kept: a skipped line it sings elsewhere, as
            # the app offers it, else any line it sings twice, so a whole press (each copy laid in, fine-tuned and heard,
            # the hearing loaded afresh on a card under 16 GB) is timed. Lines matched as the engine matches them
            # (line_seams.py › words: letters and digits in any script).
            def repeated_lines(song: dict) -> list[int]:
                heard = song.get("heard") or []
                words = [re.sub(r"[\W_]+", " ", line["text"].lower()).strip() for line in heard]
                return [number for number, line in enumerate(heard) if any(other != number and words[other] == words[number] != ""
                                                                           and heard[other]["sung"] > 0 for other in range(len(heard)))]
            def pressable(song: dict) -> list[int]:
                """The lines sung twice the app would offer a press on (app/src/shared/sung-elsewhere.ts › fixableLine): the line
                and a sung copy of it both timed. The engine refuses an untimed one (line_fix_untimed), as at 16 GB on 11-18."""
                heard, times = song["heard"], line_times(song["lines"], song["heard"])
                words = [re.sub(r"[\W_]+", " ", line["text"].lower()).strip() for line in heard]
                return [number for number in repeated_lines(song) if times[number] and any(
                    other != number and words[other] == words[number] and heard[other]["sung"] > 0 and times[other] for other in range(len(heard)))]
            usable = [(file, song) for file, song in made if song.get("lines") and song.get("heard") and pressable(song)]
            index = None
            if usable:
                source, text = usable[-1]
                heard, lines, repeated = text["heard"], text["lines"], pressable(text)
                index = next((number for number in repeated if heard[number]["sung"] == 0), repeated[0])
            if index is None:
                why = {"no hearing": sum(1 for _, song in made if not song.get("heard")), "no line times": sum(1 for _, song in made if not song.get("lines")),
                       "no line sung twice": sum(1 for _, song in made if song.get("heard") and not repeated_lines(song)),
                       "none timed": sum(1 for _, song in made if song.get("heard") and song.get("lines") and repeated_lines(song) and not pressable(song))}
                rows.append({"after": "fix this line", "failed": f"not run: of {len(made)} songs, {why}"})
            else:
                started = time.monotonic()
                engine.send(type="fix_line", request_id="fix", output_file=str(out / "fix.flac"), source_file=source, lyrics=text["lyrics"],
                            language=text["language"], bpm=text["bpm"], line=index, lines=lines,
                            heard=[{"text": line["text"], "sung": line["sung"]} for line in heard])
                answer = engine.until("line_fixed", "line_not_fixed", "failed", "cancelled", seconds=WAIT_SECONDS)[-1]
                rows.append({"after": f"fix this line, line {index + 1} ({'skipped' if heard[index]['sung'] == 0 else 'sung'}): {answer['event']}",
                             "seconds": round(time.monotonic() - started, 1), "peak_mb": peak.read(), "card_mb": card_memory_mb(),
                             "engine_mb": resident_mb(engine.process.pid)})
        engine.close()
    peak.stopped.set()
    return {"rows": rows, "log": (out / "engine.log").read_text(errors="replace")}  # whole: each song's says why


def outcomes(request: dict, lines: list | None, heard: dict, logged: str) -> dict:
    """A step's hearing and the engine's line times, each with its reason from the step's own log (music_engine/hearing.py,
    acestep_engine.py › plausible_line_times)."""
    if request.get("time_lines") is False:
        times = "not asked"
    elif lines:
        times = f"{sum(1 for line in lines if line.get('start') is not None)} of {len(lines)}"
    else:
        times = "failed" if "line_timing_failed" in logged else "implausible" if "line_timing_implausible" in logged else "none"
    if heard.get("lines"):
        hearing = f"{sum(1 for line in heard['lines'] if line['sung'] > 0)} of {len(heard['lines'])} sung"
    else:
        hearing = "mostly unheard" if heard.get("mostly_unheard") else "failed" if "hearing_failed" in logged else "none"
    return {"engine_times": times, "hearing": hearing}


def disk(music: Path, python: str) -> list[tuple[str, int]]:
    """What the setup holds, largest first, as du counts it (a file uv links from its cache counts once): each model,
    the engine environment's largest packages, and the rest of the music folder."""
    site = subprocess.run([python, "-c", "import sysconfig; print(sysconfig.get_paths()['purelib'])"],
                          capture_output=True, text=True, check=True).stdout.strip()
    folders = [*sorted((music / "models").iterdir()), *sorted(Path(site).iterdir())]
    sizes = [(str(folder.relative_to(music)) if folder.is_relative_to(music) else f"packages/{folder.name}", _bytes(folder)) for folder in folders]
    counted = sum(size for _, size in sizes)
    sizes.append(("everything else", max(0, _bytes(music) - counted)))
    return sorted(sizes, key=lambda pair: -pair[1])


def _bytes(path: Path) -> int:
    return int(subprocess.run(["du", "-sb", str(path)], capture_output=True, text=True, check=True).stdout.split()[0])


def summary(result: dict, memory_gb: int = 8, extras: bool = False) -> str:
    rows = result["rows"]
    lines = [f"Memory for each request, made and heard as the app asks, acting as a {memory_gb} GB card"
             + (", the best take first's extra take after each song" if extras else "") + ":",
             "after | seconds | peak card MB | card MB after | engine MB | engine line times | hearing"]
    lines += [f"{row['after']} | {row.get('seconds', '')} | {row.get('peak_mb', '')} | {row.get('card_mb', '')} | {row.get('engine_mb', '')}"
              f" | {row.get('engine_times', '')} | {row.get('hearing', '')}" + (f" | failed: {row['failed']}" if "failed" in row else "") for row in rows]
    songs = [row for row in rows if row["after"].startswith("song-") and " " not in row["after"] and "card_mb" in row]
    if songs:
        tally = lambda key, test: sum(1 for row in songs if test(row.get(key, "")))  # noqa: E731
        lines.append(f"of {len(songs)} songs: engine line times on {tally('engine_times', lambda value: ' of ' in value)}, "
                     f"failed {tally('engine_times', lambda value: value == 'failed')}, implausible {tally('engine_times', lambda value: value == 'implausible')}; "
                     f"heard {tally('hearing', lambda value: 'sung' in value)}, mostly unheard {tally('hearing', lambda value: value == 'mostly unheard')}, "
                     f"hearing failed {tally('hearing', lambda value: value == 'failed')}")
    if len(songs) >= 3:
        lines.append(f"growth from song 2 to song {len(songs)}: card {songs[-1]['card_mb'] - songs[1]['card_mb']:+d} MB, "
                     f"engine {songs[-1]['engine_mb'] - songs[1]['engine_mb']:+d} MB (song 1 loads what stays)")
    if "disk" in result:
        lines += ["", "On disk, largest first (GB):"]
        lines += [f"{size / 1e9:.2f} {name}" for name, size in result["disk"][:25]]
        lines.append(f"in all: {sum(size for _, size in result['disk']) / 1e9:.1f} GB")
    return "\n".join(lines)
