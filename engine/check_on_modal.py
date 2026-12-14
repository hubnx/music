"""Runs the real song engine on a rented graphics card on Modal: installs it with install.py, then
makes songs through its JSON protocol, as the app does (docs/architecture.md › The parts).

From music/ (uv and the Modal tool stay in local/, which git ignores):
    UV_CACHE_DIR=local/uv-cache UV_PYTHON_INSTALL_DIR=local/python \\
      local/tools/uvx --python 3.12 --with 'cbor2<6' modal run engine/check_on_modal.py
Add --gpu A10G when no L4 is free, --memory 8 to act as an 8 GB card, or --text-model
acestep-5Hz-lm-1.7B to compare text models. The songs, every event and the engine's log land in
local/engine-check/<card>-<memory>[-<text model>], replacing that run's last ones. --lyrics-only runs
the text experiment instead (check_songs.IDEAS), into local/lyrics-check/<card>; --redo-lines measures
Redo this line on the laptop test's song (check_redo_lines.py), into local/engine-check/<card>-redo-lines;
--restyle tries ACE-Step's cover across its strengths (check_restyle.py; --restyle-covers 0.25,1.0
--restyle-noises 0.1,0.2 for another grid), into local/engine-check/<card>-restyle; --example-songs makes
the songs the site and the setup screen play (example_songs.py), into local/example-songs (with
--example-titles "A|B", only those, into local/example-songs/more); --writings 4
writes each chip's idea that many times and counts what the engine would refuse (check_writing.py), into
local/lyrics-check/<card>-chips; --making tries a name kept in the lyrics, the singer tag and exact
instrumental lengths (check_making.py), into local/engine-check/<card>-making; --store-songs makes the songs the store screenshots show
(store_songs.py), into local/store-screens/songs; --name-line counts how often an occasion's name line is sung,
added before each chorus's first line and in its place (check_name_line.py), into local/engine-check/<card>-name-line;
--line-fix makes each skipped line of the laptop test's song again five times three ways, the line alone among them
(check_line_fix.py), into local/engine-check/<card>-line-fix; --line-seams-check keeps every Fix this line candidate for
measuring its seams on this Mac (check_line_seams.py, then measure_line_seams.py), into local/engine-check/<card>-line-seams;
--cancel times how long a press waits behind a take
canceled at each of its stages, as the best take first's background take is (check_cancel.py), into
local/engine-check/<card>-cancel; --memory-growth-check makes ten songs in a row acting as an 8 GB card, memory read
after each, and lists what the setup holds on disk (check_memory.py), into local/engine-check/<card>-memory-growth."""
import json
import shutil
import os
import subprocess
import sys
from datetime import datetime
from pathlib import Path

import modal

# check_songs.py sits beside this file here, and in /root/engine inside Modal's machine.
sys.path[:0] = [str(Path(__file__).parent), "/root/engine"]
import check_cancel  # noqa: E402
import check_memory  # noqa: E402
import check_line_fix  # noqa: E402
import check_line_fix_timing  # noqa: E402
import check_redo_timing  # noqa: E402
import check_hearing_by_card  # noqa: E402
import check_redo_truth  # noqa: E402
import check_hearing_repeatable  # noqa: E402
import check_redo_agreement  # noqa: E402
import check_lit_lyrics  # noqa: E402
import check_line_seams  # noqa: E402
import check_name_line  # noqa: E402
import check_redo_lines  # noqa: E402
import check_restyle  # noqa: E402
import check_songs  # noqa: E402
from check_writing import chip_ideas, writing_summary  # noqa: E402
import example_songs  # noqa: E402
import store_songs  # noqa: E402
import fetch_ace_step  # noqa: E402

ENGINE = Path(__file__).parent
MUSIC = Path("/root/music")  # the app's folder for big files, as on a user's computer
# The ACE-Step code the app carries, fetched and checked on this Mac before the machine is built.
LOCAL_CODE = ENGINE.parent / "local" / "ace-step" / fetch_ace_step.ARCHIVE_NAME
CODE = Path("/root") / fetch_ace_step.ARCHIVE_NAME
if modal.is_local():
    fetch_ace_step.fetch(LOCAL_CODE.parent)
OUT = Path("/root/songs")
UV_VERSION = (ENGINE / "uv-version.txt").read_text().strip() if (ENGINE / "uv-version.txt").exists() else ""
CPU_CORES = 4  # an L4 machine's usual share; more waited long for a card in the speed tests

# The app's own line times and part picker, run on the card by Node (it strips their types itself), so a check picks a part
# as the app would (check_redo_agreement.py): the version the app's tools use, and only the files the picker reads.
NODE_VERSION = "24.22.2"
APP = ENGINE.parent / "app"
APP_FILES = ("package.json", "scripts/redo-pick.ts", "electron/line-times.ts", "src/lyric-lines.ts")
image = (
    modal.Image.from_registry("ubuntu:24.04", add_python="3.12")
    .apt_install("curl", "ca-certificates", "build-essential", "xz-utils")  # torch.compile needs a C compiler
    .run_commands(f"curl -LsSf https://astral.sh/uv/{UV_VERSION}/install.sh | env UV_UNMANAGED_INSTALL=/usr/local/bin sh",
                  f"curl -fsSL https://nodejs.org/dist/v{NODE_VERSION}/node-v{NODE_VERSION}-linux-x64.tar.xz | tar -xJ -C /opt"
                  f" && ln -sf /opt/node-v{NODE_VERSION}-linux-x64/bin/node /usr/local/bin/node")
    .add_local_dir(ENGINE, "/root/engine", ignore=["tests", "__pycache__", "*.pyc"])
    .add_local_file(LOCAL_CODE, str(CODE))
)
for app_file in APP_FILES:
    image = image.add_local_file(APP / app_file, f"/root/app/{app_file}")
app = modal.App("music-engine-check", image=image)


@app.function(gpu="L4", cpu=CPU_CORES, memory=16 * 1024, timeout=60 * 60)
def check(memory_gb: int | None, text_model: str | None, line_timing: bool = False, redo: bool = False) -> dict:
    environment = _environment(memory_gb)
    installed = _install(environment)
    if "failed" in installed:
        return installed
    set_up = _bytes_on_disk(MUSIC)
    songs = check_songs.songs_to_make(Path(installed["ace_step"]))
    planned: list[dict] = []  # the redos asked for, with what measuring them needs

    def redos(events: list[dict]) -> list[dict]:
        planned.extend(_redo_requests(events))
        return [{name: value for name, value in request.items() if name != "words"} for request in planned]

    events = check_songs.make(installed["python"], MUSIC / "models", OUT, songs,
                              ["--text-model", text_model] if text_model else None, environment,
                              follow_ups=redos if redo else None, hear=True)
    return {"songs": songs, "events": events, "log": (OUT / "engine.log").read_text()[-400000:],
            "files": {path.name: path.read_bytes() for path in OUT.glob("*.flac")},
            "line_timing": _line_timing(installed["python"], events, environment) if line_timing else None,
            "redo": _redo_report(installed["python"], events, planned, environment) if redo else None,
            "disk": {"set_up": set_up, "models": _bytes_on_disk(MUSIC / "models"), "in_all": _bytes_on_disk(MUSIC),
                     "model_folders": sorted(path.name for path in (MUSIC / "models").iterdir())}}


def _line_timing(python: str, events: list[dict], environment: dict) -> list[dict]:
    """check_line_timing.py's report: the engine's line times against Whisper's word times. Whisper
    goes into the engine's environment only now, after the songs are made, so it can't change them."""
    subprocess.run(["uv", "pip", "install", "--python", python, "openai-whisper"], check=True, capture_output=True, env=environment)
    languages = {event["request_id"]: event["language"] for event in events if event["event"] == "song_text"}
    songs = [{"file": event["output_file"], "language": languages.get(event["request_id"], "en"), "lines": event.get("lines") or []}
             for event in events if event["event"] == "song_done" and event.get("lines")]
    run = subprocess.run([python, "/root/engine/check_line_timing.py", json.dumps(songs)], capture_output=True, text=True, env=environment)
    found = [line for line in run.stdout.splitlines() if line.startswith("[")]
    return json.loads(found[-1]) if found else [{"failed": run.stderr[-3000:]}]


def _redo_requests(events: list[dict]) -> list[dict]:
    """For up to three songs with timed lines, a section made again: the second with two timed lines
    or more (often the first chorus), or the first; half a second before it, a second after."""
    texts = {event["request_id"]: event for event in events if event["event"] == "song_text"}
    requests: list[dict] = []
    for event in events:
        if event["event"] != "song_done" or not event.get("lines") or len(requests) == 3:
            continue
        text = texts[event["request_id"]]
        stretch = check_redo_lines.section_stretch(text["lyrics"], event["lines"], event["length_seconds"])
        if stretch:
            number = len(requests) + 1
            start, end, words, _ = stretch
            requests.append({"type": "redo_part", "request_id": f"redo-{number}", "output_file": str(OUT / f"redo-{number}.flac"),
                             "source_file": event["output_file"], "caption": text["caption"], "lyrics": text["lyrics"],
                             "language": text["language"], "bpm": text["bpm"], "key": text["key"] or "",
                             "time_signature": text["time_signature"] or "", "length_seconds": event["length_seconds"],
                             "start": start, "end": end, "seed": None, "words": words})
    return requests


def _redo_report(python: str, events: list[dict], planned: list[dict], environment: dict) -> list[dict]:
    """check_redo.py's report on each redo made, with what it took."""
    subprocess.run(["uv", "pip", "install", "--python", python, "openai-whisper"], check=True, capture_output=True, env=environment)
    done = {event["request_id"]: event for event in events if event["event"] == "song_done"}
    redos = [{"original": request["source_file"], "redo": request["output_file"], "start": request["start"], "end": request["end"],
              "language": request["language"], "words": request["words"]} for request in planned if request["request_id"] in done]
    run = subprocess.run([python, "/root/engine/check_redo.py", json.dumps(redos), str(MUSIC / "models")], capture_output=True, text=True, env=environment)
    found = [line for line in run.stdout.splitlines() if line.startswith("[")]
    report = json.loads(found[-1]) if found else [{"failed": run.stderr[-3000:]}]
    sources = {event["output_file"]: event for event in done.values()}
    for entry, request in zip(report, [request for request in planned if request["request_id"] in done]):
        entry["seconds_to_make"] = done[request["request_id"]]["seconds"]["total"]
        # The part's lines timed in the original, and how many the redone take timed believably again.
        original = sources[request["source_file"]].get("lines") or []
        redone = done[request["request_id"]].get("lines") or []
        inside = [index for index, line in enumerate(original)
                  if line["start"] is not None and line["end"] > request["start"] and line["start"] < request["end"]]
        entry["part_lines_timed"] = [sum(index < len(redone) and redone[index]["start"] is not None for index in inside), len(inside)]
    return report


def _bytes_on_disk(folder: Path) -> int:
    """Counted by du, as a computer's free space is: files uv links from its cache into the engine's
    environment count once."""
    return int(subprocess.run(["du", "-sb", str(folder)], capture_output=True, text=True, check=True).stdout.split()[0])


def _environment(memory_gb: int | None = None) -> dict:
    environment = dict(os.environ, OMP_NUM_THREADS=str(CPU_CORES), HF_HOME=str(MUSIC / "huggingface"),
                       TOKENIZERS_PARALLELISM="false", PYTHONUNBUFFERED="1")
    if memory_gb:
        environment["MAX_CUDA_VRAM"] = str(memory_gb)  # ACE-Step then picks, and keeps to, that card's settings
    return environment


def _install(environment: dict) -> dict:
    """install.py's last event: "installed" with the engine's Python, or "failed" with the log."""
    install = subprocess.run(["uv", "run", "--no-project", "--python", "3.12", "/root/engine/install.py",
                              "--uv", "uv", "--code", str(CODE), "--into", str(MUSIC)],
                             capture_output=True, text=True, env=environment)
    events = [json.loads(line) for line in install.stdout.splitlines() if line.startswith("{")]
    if events and events[-1]["event"] == "installed":
        return events[-1]
    return {"failed": events[-1:] or install.stdout[-2000:], "log": install.stderr[-6000:]}


@app.function(gpu="L4", cpu=CPU_CORES, memory=16 * 1024, timeout=60 * 60)
def line_redos(song: dict) -> dict:
    """Redo this line on the laptop test's song (check_redo_lines.py): the takes, the redos, each heard, and measured."""
    environment = _environment()
    installed = _install(environment)
    if "failed" in installed:
        return installed
    return check_redo_lines.run(installed["python"], MUSIC / "models", OUT, environment, song)


@app.function(gpu="L4", cpu=CPU_CORES, memory=16 * 1024, timeout=90 * 60)
def restyles(covers: str = "", noises: str = "") -> dict:
    """Restyle across its strengths (check_restyle.py), the grid given or its own: the takes as Ogg Vorbis, the
    report and the log."""
    environment = _environment()
    installed = _install(environment)
    if "failed" in installed:
        return installed
    run = subprocess.run([installed["python"], "/root/engine/check_restyle.py", str(MUSIC / "models"), str(OUT),
                          *([covers, noises] if covers and noises else [])],
                         cwd="/root/engine", capture_output=True, text=True, env=environment)
    report = OUT / "report.json"
    return {"report": json.loads(report.read_text()) if report.exists() else None, "log": run.stderr[-400000:],
            "files": {path.name: path.read_bytes() for path in OUT.glob("*.ogg")}}


@app.function(gpu="L4", cpu=CPU_CORES, memory=16 * 1024, timeout=90 * 60)
def making_songs() -> dict:
    """Names, the singer tag and instrumental lengths (check_making.py), with Demucs added to the engine's
    environment only now, after setup, so it can't change what setup installs."""
    environment = _environment()
    installed = _install(environment)
    if "failed" in installed:
        return installed
    subprocess.run(["uv", "pip", "install", "--python", installed["python"], "demucs==4.0.1"], check=True, capture_output=True, env=environment)
    run = subprocess.run([installed["python"], "/root/engine/check_making.py", str(MUSIC / "models"), str(OUT)],
                         cwd="/root/engine", capture_output=True, text=True, env=environment)
    report = OUT / "report.json"
    return {"report": json.loads(report.read_text()) if report.exists() else None, "log": run.stderr[-400000:],
            "files": {path.name: path.read_bytes() for path in OUT.glob("*.ogg")}}


@app.function(gpu="L4", cpu=CPU_CORES, memory=16 * 1024, timeout=60 * 60)
def writing(plan: dict, memory_gb: int = 0) -> dict:
    """The text model's writings for the chips' ideas, classified by the engine's checks (check_writing.py); acting as a
    card of memory_gb when given, the text model loaded as that card's engine would."""
    environment = _environment(memory_gb or None)
    installed = _install(environment)
    if "failed" in installed:
        return installed
    run = subprocess.run([installed["python"], "/root/engine/check_writing.py", str(MUSIC / "models"), json.dumps(plan)],
                         cwd="/root/engine", capture_output=True, text=True, env=environment)
    found = [line for line in run.stdout.splitlines() if line.startswith("RESULTS ")]
    return {"results": json.loads(found[-1][len("RESULTS "):]) if found else [], "log": run.stderr[-200000:]}


@app.function(gpu="L4", cpu=CPU_CORES, memory=16 * 1024, timeout=90 * 60)
def songs_for_the_examples(titles: list[str]) -> dict:
    """The example songs the site and the setup screen play (example_songs.py): all, or those titled."""
    environment = _environment()
    installed = _install(environment)
    if "failed" in installed:
        return installed
    return example_songs.make(installed["python"], MUSIC / "models", OUT, environment, titles or None)


@app.function(gpu="L4", cpu=CPU_CORES, memory=16 * 1024, timeout=120 * 60)
def line_fixes(song: dict) -> dict:
    """Each skipped line made again five times three ways, every try heard (check_line_fix.py)."""
    environment = _environment()
    installed = _install(environment)
    if "failed" in installed:
        return installed
    return check_line_fix.run(installed["python"], MUSIC / "models", OUT, environment, song)


@app.function(gpu="L4", cpu=CPU_CORES, memory=16 * 1024, timeout=120 * 60)
def line_seams(song: dict | None, idea: str | None = None) -> dict:
    """Each skipped line made again five times as Fix this line makes it, every try heard, each take and each try's
    window kept for measuring its seams on this Mac (check_line_seams.py); a song from an idea if no song is given."""
    environment = _environment()
    installed = _install(environment)
    if "failed" in installed:
        return installed
    result = check_line_seams.run(installed["python"], MUSIC / "models", OUT, environment, song, idea)
    return {**result, "files": {path.name: path.read_bytes() for path in OUT.glob("*.flac")}}


@app.function(gpu="L4", cpu=CPU_CORES, memory=16 * 1024, timeout=90 * 60)
def redo_timing() -> dict:
    """A redone part's line times from the hearing against the aligner's, on a card where both run (check_redo_timing.py)."""
    environment = _environment()
    installed = _install(environment)
    if "failed" in installed:
        return installed
    return check_redo_timing.run(installed["python"], MUSIC / "models", OUT, environment)


# Measuring runs in its own environment, never the engine's: torchaudio 2.7.1, where the MMS aligner is as documented, and Demucs.
MEASURE_PYTHON = ["uv", "run", "--no-project", "--python", "3.11", "--with", "torch==2.7.1", "--with", "torchaudio==2.7.1",
                  "--with", "demucs==4.0.1", "--with", "soundfile", "--with", "numpy<2.3", "python"]
REDO_TRUTH_MEASURE = [*MEASURE_PYTHON, "/root/engine/redo_truth_measure.py"]


@app.function(gpu="L4", cpu=CPU_CORES, memory=16 * 1024, timeout=120 * 60)
def lit_lyrics(bench: list[dict], audio: dict[str, bytes]) -> dict:
    """The hearing's line times against people's labels, the method checked first; then our songs if it's trusted; and
    the other languages for the no-singing guard (check_lit_lyrics.py)."""
    environment = _environment()
    installed = _install(environment)
    if "failed" in installed:
        return installed
    return check_lit_lyrics.run(installed["python"], MUSIC / "models", OUT, environment, bench, audio, MEASURE_PYTHON)


@app.function(gpu="L4", cpu=CPU_CORES, memory=16 * 1024, timeout=120 * 60)
def lit_held_out(bench: list[dict], audio: dict[str, bytes]) -> dict:
    """The benchmark's held-out songs heard and measured, none of ours made (check_lit_lyrics.py, held_out)."""
    environment = _environment()
    installed = _install(environment)
    if "failed" in installed:
        return installed
    return check_lit_lyrics.run(installed["python"], MUSIC / "models", OUT, environment, bench, audio, MEASURE_PYTHON, held_out=True)


@app.function(gpu="L4", cpu=CPU_CORES, memory=16 * 1024, timeout=120 * 60)
def redo_agreement(silent_texts: list[dict]) -> dict:
    """Twenty songs, each part picked as the app picks it and made again; both of a Redo's timings kept; and takes with no
    singing, every take heard with its transcript kept (check_redo_agreement.py)."""
    environment = _environment()
    installed = _install(environment)
    if "failed" in installed:
        return installed
    return check_redo_agreement.run(installed["python"], MUSIC / "models", OUT, environment, check_redo_agreement.IDEAS, silent_texts)


@app.function(gpu="L4", cpu=CPU_CORES, memory=16 * 1024, timeout=120 * 60)
def hearing_repeatable(planned: list[dict]) -> dict:
    """Sung takes and takes with no singing, each heard every way through four copies, and the places checked against the
    voice (check_hearing_repeatable.py)."""
    environment = _environment()
    installed = _install(environment)
    if "failed" in installed:
        return installed
    return check_hearing_repeatable.run(installed["python"], MUSIC / "models", OUT, environment, planned, MEASURE_PYTHON)


@app.function(gpu="L4", cpu=CPU_CORES, memory=16 * 1024, timeout=120 * 60)
def redo_truth() -> dict:
    """Twelve songs with a part made again, both timings and hearings kept, then where each part's lines really start
    (check_redo_truth.py)."""
    environment = _environment()
    installed = _install(environment)
    if "failed" in installed:
        return installed
    return check_redo_truth.run(installed["python"], MUSIC / "models", OUT, environment, REDO_TRUTH_MEASURE)


@app.function(gpu="L4", cpu=CPU_CORES, memory=16 * 1024, timeout=120 * 60)
def hearing_by_card(memory_gb: int, texts: list[dict]) -> dict:
    """The same texts made and heard acting as `memory_gb`; under 16 GB, each take heard again by a fresh engine acting
    as 16 GB on the same card (check_hearing_by_card.py)."""
    environment = _environment(memory_gb)
    installed = _install(environment)
    if "failed" in installed:
        return installed
    return check_hearing_by_card.run(installed["python"], MUSIC / "models", OUT, environment, texts, memory_gb,
                                     _environment(16) if memory_gb < 16 else None)


@app.function(gpu="L4", cpu=CPU_CORES, memory=16 * 1024, timeout=60 * 60)
def line_fix_timing(song: dict, takes: dict, files: dict) -> dict:
    """A press of Fix this line timed on a card acting as 8 GB, warm and cold, fixed and not (check_line_fix_timing.py)."""
    environment = _environment(8)
    installed = _install(environment)
    if "failed" in installed:
        return installed
    return check_line_fix_timing.run(installed["python"], MUSIC / "models", OUT, environment, song, takes, files)


@app.function(gpu="L4", cpu=CPU_CORES, memory=16 * 1024, timeout=120 * 60)
def memory_growth(memory_gb: int = 8, extras: bool = False) -> dict:
    """Ten songs in a row acting as a card of that size, with the best take first's extras if asked, then a Redo and a
    Fix this line try; memory read at each one's peak and after, and what the setup holds (check_memory.py)."""
    environment = _environment(memory_gb)
    installed = _install(environment)
    if "failed" in installed:
        return installed
    result = check_memory.run(installed["python"], MUSIC / "models", OUT, environment, [idea for idea, _ in check_songs.IDEAS], extras=extras)
    return {**result, "disk": check_memory.disk(MUSIC, installed["python"])}


@app.function(gpu="L4", cpu=CPU_CORES, memory=16 * 1024, timeout=60 * 60)
def cancels(song: dict) -> dict:
    """A take canceled at each of its stages and the person's sent behind it, each timed (check_cancel.py)."""
    environment = _environment()
    installed = _install(environment)
    if "failed" in installed:
        return installed
    return check_cancel.run(installed["python"], MUSIC / "models", OUT, environment, song)


@app.function(gpu="L4", cpu=CPU_CORES, memory=16 * 1024, timeout=90 * 60)
def name_lines() -> dict:
    """An occasion's name line, added and in place, each take heard (check_name_line.py)."""
    environment = _environment()
    installed = _install(environment)
    if "failed" in installed:
        return installed
    return check_name_line.make(installed["python"], MUSIC / "models", OUT, environment)


@app.function(gpu="L4", cpu=CPU_CORES, memory=16 * 1024, timeout=60 * 60)
def songs_for_the_stores() -> dict:
    """The songs the store screenshots show (store_songs.py)."""
    environment = _environment()
    installed = _install(environment)
    if "failed" in installed:
        return installed
    return store_songs.make(installed["python"], MUSIC / "models", OUT, environment)


# The text experiment (--lyrics-only): ACE-Step's Simple Mode alone, no music, across text models,
# temperatures and with the singing language locked or free.
# How the idea is put to Simple Mode: as typed (what the engine does), and two that say outright
# what the lyrics are about (2026-11-02, after lyrics drifted off the idea 4 times in 10).
LYRIC_PHRASINGS = [
    "{idea}",
    "{idea}. The lyrics are about this.",
    "Song about: {idea}. Every verse and the chorus stay on this subject.",
]
LYRICS_EXPERIMENT = r"""
import gc, json, os, sys, time
from pathlib import Path
import torch
from acestep.gpu_config import get_gpu_config, resolve_lm_backend, set_global_gpu_config
from acestep.inference import create_sample
from acestep.llm_inference import LLMHandler
from acestep.model_downloader import ensure_lm_model, ensure_main_model

models = Path(os.environ["ACESTEP_CHECKPOINTS_DIR"])
plan = json.loads(sys.argv[1])
gpu = get_gpu_config()
set_global_gpu_config(gpu)
backend = resolve_lm_backend(gpu.recommended_backend, gpu)
ok, message = ensure_main_model(models)
if not ok:
    raise SystemExit(message)
results = []
for text_model in plan["text_models"]:
    ok, message = ensure_lm_model(text_model, models)
    if not ok:
        raise SystemExit(message)
    llm = LLMHandler()
    status, ok = llm.initialize(checkpoint_dir=str(models), lm_model_path=text_model, backend=backend,
                                device="auto", offload_to_cpu=False)
    if not ok:
        raise SystemExit(status)
    for temperature in plan["temperatures"]:
        for locked in plan["locked"]:
            for phrasing in plan["phrasings"]:
              for idea, language in plan["ideas"]:
                started = time.perf_counter()
                sample = create_sample(llm, query=phrasing.format(idea=idea), vocal_language=language if locked else None,
                                       temperature=temperature)
                results.append({"text_model": text_model, "temperature": temperature, "locked": locked,
                                "phrasing": phrasing,
                                "idea": idea, "expected": language, "seconds": round(time.perf_counter() - started, 1),
                                "success": sample.success, "error": sample.error, "language": sample.language,
                                "bpm": sample.bpm, "duration": sample.duration, "key": sample.keyscale,
                                "caption": sample.caption, "lyrics": sample.lyrics})
    del llm
    gc.collect()
    torch.cuda.empty_cache()
print("RESULTS " + json.dumps(results))
"""


@app.function(gpu="L4", cpu=CPU_CORES, memory=16 * 1024, timeout=60 * 60)
def lyrics() -> dict:
    environment = _environment()
    installed = _install(environment)
    if "failed" in installed:
        return installed
    environment["ACESTEP_CHECKPOINTS_DIR"] = str(MUSIC / "models")
    plan = {"text_models": ["acestep-5Hz-lm-0.6B"], "temperatures": [0.7], "locked": [True],
            "phrasings": LYRIC_PHRASINGS, "ideas": check_songs.IDEAS}
    run = subprocess.run([installed["python"], "-c", LYRICS_EXPERIMENT, json.dumps(plan)], cwd=installed["ace_step"],
                         capture_output=True, text=True, env=environment)
    found = [line for line in run.stdout.splitlines() if line.startswith("RESULTS ")]
    return {"results": json.loads(found[-1][len("RESULTS "):]) if found else [], "log": run.stderr[-20000:]}


@app.local_entrypoint()
def main(gpu: str = "L4", memory: int = 0, text_model: str = "", lyrics_only: bool = False, line_timing: bool = False,
         redo: bool = False, redo_lines: bool = False, store_songs: bool = False, restyle: bool = False, making: bool = False,
         restyle_covers: str = "", restyle_noises: str = "", example_songs: bool = False, example_titles: str = "", writings: int = 0,
         name_line: bool = False, line_fix: bool = False, cancel: bool = False, memory_growth_check: bool = False,
         memory_sizes: str = "8", extras: bool = False, line_seams_check: bool = False, line_seams_ideas: str = "", line_fix_timing_check: bool = False,
         redo_timing_check: bool = False, hearing_by_card_check: bool = False, redo_truth_check: bool = False,
         hearing_repeatable_check: bool = False, redo_agreement_check: bool = False, lit_lyrics_check: bool = False,
         lit_held_out_check: bool = False):
    import card_runs  # here only: the card's machine needs no copy of it

    card_runs.allow("check_on_modal.py")
    if lit_held_out_check:
        # The held-out songs: private measurement only, their files deleted once the numbers are kept (decided 2026-11-18).
        songs_folder = ENGINE.parent / "local" / "jamendo-nc"
        bench, audio = check_lit_lyrics.fetch_bench(songs_folder, non_commercial=True)
        result = lit_held_out.with_options(gpu=gpu).remote(bench, audio)
        folder = fresh_folder(ENGINE.parent / "local" / "engine-check" / f"{gpu.lower()}-lit-held-out")
        for name, text in result.get("logs", {}).items():
            (folder / f"{name}.log").write_text(text)
        if "failed" in result:
            print(f"Failed: {json.dumps(result['failed'])[:2000]}\nLogs: {folder}")
            return
        (folder / "bench-heard.json").write_text(json.dumps([{"take": row["take"], "heard": row["lines"]} for row in result["bench_heard"] if "lines" in row]))
        bench_times = json.loads(subprocess.run(["pnpm", "exec", "node", "scripts/hearing-times.ts", str(folder / "bench-heard.json")],
                                                cwd=ENGINE.parent / "app", capture_output=True, text=True, check=True).stdout)
        summary = check_lit_lyrics.held_out_summary(result, bench_times)
        # Kept: the numbers, the labels (MIT) and the times; not the songs' lyrics, audio or transcripts.
        kept = {"bench": [{key: value for key, value in song.items() if key != "lyrics"} for song in result["bench"]],
                "bench_truth": [{key: value for key, value in item.items() if key not in ("lyrics", "file")} for item in result["bench_truth"]],
                "bench_times": bench_times, "method": result["method"]}
        (folder / "result.json").write_text(json.dumps(kept, indent=1))
        (folder / "bench-heard.json").unlink()
        (folder / "summary.txt").write_text(summary + "\n")
        shutil.rmtree(songs_folder)
        print(f"{summary}\nThe numbers and the summary: {folder}; the held-out songs' files deleted ({songs_folder})")
        return
    if lit_lyrics_check:
        bench, audio = check_lit_lyrics.fetch_bench(ENGINE.parent / "local" / "jamendo")
        result = lit_lyrics.with_options(gpu=gpu).remote(bench, audio)
        folder = fresh_folder(ENGINE.parent / "local" / "engine-check" / f"{gpu.lower()}-lit-lyrics")
        (folder / "engine.log").write_text(result.get("log", ""))
        for name, text in result.get("logs", {}).items():
            (folder / f"{name}.log").write_text(text)
        if "failed" in result:
            print(f"Failed: {json.dumps(result['failed'])[:2000]}\nLogs: {folder}")
            return
        (folder / "transcripts").mkdir()
        for name, text in result["transcripts"].items():
            (folder / "transcripts" / f"{name}.json").write_text(text)
        kept = {key: value for key, value in result.items() if key not in ("transcripts", "log", "logs")}
        (folder / "result.json").write_text(json.dumps(kept, indent=1))
        # The app's own line times, on this Mac: the benchmark's from its hearing alone, ours both ways.
        (folder / "bench-heard.json").write_text(json.dumps([{"take": row["take"], "heard": row["lines"]} for row in result["bench_heard"] if "lines" in row]))
        app = ENGINE.parent / "app"
        bench_times = json.loads(subprocess.run(["pnpm", "exec", "node", "scripts/hearing-times.ts", str(folder / "bench-heard.json")], cwd=app,
                                                capture_output=True, text=True, check=True).stdout)
        our_times = json.loads(subprocess.run(["pnpm", "exec", "node", "scripts/redo-times.ts", str(folder / "result.json")], cwd=app,
                                              capture_output=True, text=True, check=True).stdout) if result["songs"] else []
        (folder / "times.json").write_text(json.dumps({"bench": bench_times, "ours": our_times}))
        summary = check_lit_lyrics.summary(result, bench_times, our_times)
        (folder / "summary.txt").write_text(summary + "\n")
        print(f"{summary}\nEverything heard, measured and timed, the logs and the summary: {folder}")
        return
    if redo_agreement_check:
        silent_texts = check_hearing_by_card.texts_from(sorted((ENGINE.parent / "local" / "store-screens").glob("songs*/events.jsonl")), 10)
        result = redo_agreement.with_options(gpu=gpu).remote(silent_texts)
        folder = fresh_folder(ENGINE.parent / "local" / "engine-check" / f"{gpu.lower()}-redo-agreement")
        (folder / "engine.log").write_text(result.get("log", ""))
        (folder / "hearing.log").write_text(result.get("hearing_log", ""))
        if "failed" in result:
            print(f"Failed: {json.dumps(result['failed'])[:2000]}\nLog: {folder / 'engine.log'}")
            return
        (folder / "transcripts").mkdir()
        for name, text in result["transcripts"].items():
            (folder / "transcripts" / f"{name}.json").write_text(text)
        (folder / "result.json").write_text(json.dumps({key: result[key] for key in ("songs", "silent", "hearings")}, indent=1))
        timed = subprocess.run(["pnpm", "exec", "node", "scripts/redo-times.ts", str(folder / "result.json")], cwd=ENGINE.parent / "app",
                               capture_output=True, text=True, check=True)
        (folder / "times.json").write_text(timed.stdout)
        summary = check_redo_agreement.summary(result, json.loads(timed.stdout))
        (folder / "summary.txt").write_text(summary + "\n")
        print(f"{summary}\nThe songs, both timings, every hearing and transcript, the logs and the summary: {folder}")
        return
    if hearing_repeatable_check:
        # The confirming run (2026-11-18): 40 fresh sung takes and 10 fresh silent ones, as now and the
        # voice first, over two cards at once.
        texts = check_hearing_by_card.texts_from(sorted((ENGINE.parent / "local" / "store-screens").glob("songs*/events.jsonl")), 40)
        planned = check_hearing_repeatable.plan(texts, 40, check_hearing_repeatable.SILENT_TAKES, languages=False, fresh=37)
        calls = [hearing_repeatable.with_options(gpu=gpu).spawn(planned[half::2]) for half in (0, 1)]
        results = [call.get() for call in calls]
        folder = fresh_folder(ENGINE.parent / "local" / "engine-check" / f"{gpu.lower()}-hearing-repeatable")
        for number, part in enumerate(results, 1):
            (folder / f"engine-card-{number}.log").write_text(part.get("log", ""))
            for name, text in part.get("logs", {}).items():
                (folder / f"{name.replace(' ', '-')}-card-{number}.log").write_text(text)
        failed = [part["failed"] for part in results if "failed" in part]
        if failed:
            print(f"Failed: {json.dumps(failed)[:2000]}")
            return
        result = {key: [item for part in results for item in part.get(key, [])] for key in ("takes", "hearings", "voice", "separations")}
        (folder / "result.json").write_text(json.dumps(result))
        summary = check_hearing_repeatable.summary(result)
        (folder / "summary.txt").write_text(summary + "\n")
        print(f"{summary}\nThe takes, every hearing, the voice check, the logs and the summary: {folder}")
        return
    if redo_truth_check:
        result = redo_truth.with_options(gpu=gpu).remote()
        folder = fresh_folder(ENGINE.parent / "local" / "engine-check" / f"{gpu.lower()}-redo-truth")
        (folder / "engine.log").write_text(result.get("log", ""))
        (folder / "measure.log").write_text(result.get("measure_log", ""))
        if "failed" in result:
            print(f"Failed: {json.dumps(result['failed'])[:2000]}\nLog: {folder / 'engine.log'}")
            return
        (folder / "result.json").write_text(json.dumps({key: result[key] for key in ("songs", "truth")}, indent=1))
        if result["truth"] is None:
            print(f"The truth wasn't measured (exit {result['measure_code']}): {folder / 'measure.log'}")
            return
        timed = subprocess.run(["pnpm", "exec", "node", "scripts/redo-times.ts", str(folder / "result.json")], cwd=ENGINE.parent / "app",
                               capture_output=True, text=True, check=True)
        (folder / "times.json").write_text(timed.stdout)
        summary = check_redo_truth.summary(result, json.loads(timed.stdout))
        (folder / "summary.txt").write_text(summary + "\n")
        print(f"{summary}\nThe songs, the truth, the app's times, the logs and the summary: {folder}")
        return
    if hearing_by_card_check:
        # The store pictures' kept texts, the same at each size; 8 GB and 16 GB each on its own card, at once.
        texts = check_hearing_by_card.texts_from(sorted((ENGINE.parent / "local" / "store-screens").glob("songs*/events.jsonl")))
        calls = [(size, hearing_by_card.with_options(gpu=gpu).spawn(size, texts)) for size in (8, 16)]
        folder = fresh_folder(ENGINE.parent / "local" / "engine-check" / f"{gpu.lower()}-hearing-by-card")
        rows = []
        for size, call in calls:
            result = call.get()
            for name, text in result.get("logs", {}).items():
                (folder / f"engine {name}.log").write_text(text)
            if "failed" in result:
                print(f"{size} GB failed: {json.dumps(result['failed'])[:2000]}")
                (folder / f"failed-{size}gb.json").write_text(json.dumps(result, indent=1, default=str))
                continue
            rows += result["rows"]
        (folder / "result.json").write_text(json.dumps({"texts": texts, "rows": rows}, indent=1))
        summary = check_hearing_by_card.summary(rows)
        (folder / "summary.txt").write_text(summary + "\n")
        print(f"{summary}\nThe texts, the rows, each engine's log and the summary: {folder}")
        return
    if memory_growth_check:
        # Each card size its own run, all at once, each on its own card (a run is about half an hour).
        sizes = [int(size) for size in memory_sizes.split(",") if size.strip()]
        calls = [(size, memory_growth.with_options(gpu=gpu).spawn(size, extras)) for size in sizes]
        for size, call in calls:
            result = call.get()
            folder = fresh_folder(ENGINE.parent / "local" / "engine-check" / f"{gpu.lower()}-memory-{size}gb{'-extras' if extras else ''}")
            (folder / "engine.log").write_text(result.get("log", ""))
            if "failed" in result:
                print(f"{size} GB failed: {json.dumps(result['failed'])[:2000]}\nLog: {folder / 'engine.log'}")
                continue
            (folder / "result.json").write_text(json.dumps({"rows": result["rows"], "disk": result["disk"]}, indent=1))
            summary = check_memory.summary(result, size, extras)
            (folder / "summary.txt").write_text(summary + "\n")
            print(summary)
            print(f"The rows, the disk, the log and the summary: {folder}")
        return
    if cancel:
        from check_lyrics_sung import OWNER_SONG, fewer_copies  # imported here, as that script imports this one
        song = {"caption": OWNER_SONG["caption"], "lyrics": fewer_copies(OWNER_SONG["lyrics"]), "language": OWNER_SONG["language"],
                "bpm": OWNER_SONG["bpm"], "key": OWNER_SONG["key"], "time_signature": OWNER_SONG["time_signature"]}
        result = cancels.with_options(gpu=gpu).remote(song)
        folder = fresh_folder(ENGINE.parent / "local" / "engine-check" / f"{gpu.lower()}-cancel")
        (folder / "engine.log").write_text(result.get("log", ""))
        if "failed" in result:
            print(f"Failed: {json.dumps(result['failed'])[:2000]}\nLog: {folder / 'engine.log'}")
            return
        (folder / "rows.json").write_text(json.dumps(result["rows"], indent=1))
        (folder / "timeline.jsonl").write_text("".join(json.dumps(event) + "\n" for event in result["timeline"]))
        summary = check_cancel.summary(result)
        (folder / "summary.txt").write_text(summary + "\n")
        print(summary)
        print(f"Every row, the timeline, the log and the summary: {folder}")
        return
    if redo_timing_check:
        result = redo_timing.with_options(gpu=gpu).remote()
        folder = fresh_folder(ENGINE.parent / "local" / "engine-check" / f"{gpu.lower()}-redo-timing")
        (folder / "engine.log").write_text(result.get("log", ""))
        if "failed" in result:
            print(f"Failed: {result['failed']}\nLog: {folder / 'engine.log'}")
            return
        summary = check_redo_timing.summary(result["rows"])
        (folder / "summary.txt").write_text(summary + "\n")
        print(summary)
        return
    if line_fix_timing_check:
        # Run 4's kept takes and their hearings (local/engine-check/l4-line-seams), sent to the card.
        kept = ENGINE.parent / "local" / "engine-check" / "l4-line-seams"
        song = json.loads((kept / "song.json").read_text())
        takes = {take["take"]: take for take in json.loads((kept / "takes.json").read_text())}
        files = {f"{name}.flac": (kept / f"{name}.flac").read_bytes() for name, _, _ in check_line_fix_timing.CASES}
        result = line_fix_timing.with_options(gpu=gpu).remote(song, takes, files)
        folder = fresh_folder(ENGINE.parent / "local" / "engine-check" / f"{gpu.lower()}-line-fix-timing")
        (folder / "engine.log").write_text(result.get("log", ""))
        if "failed" in result:
            print(f"Failed: {result['failed']}\nLog: {folder / 'engine.log'}")
            return
        summary = check_line_fix_timing.summary(result["rows"])
        (folder / "summary.txt").write_text(summary + "\n")
        print(summary)
        return
    if line_seams_ideas:
        # More songs for the seams run, each its own card at once: "name=idea;name=idea" (gate 2's ballad and fast pop).
        ideas = [part.split("=", 1) for part in line_seams_ideas.split(";") if "=" in part]
        calls = [(name.strip(), line_seams.with_options(gpu=gpu).spawn(None, idea.strip())) for name, idea in ideas]
        for name, call in calls:
            folder = fresh_folder(ENGINE.parent / "local" / "engine-check" / f"{gpu.lower()}-line-seams-{name}")
            print(f"{name}: {check_line_seams.write(folder, call.get())}")
        return
    if line_seams_check:
        from check_lyrics_sung import OWNER_SONG, fewer_copies  # imported here, as that script imports this one
        song = {"caption": OWNER_SONG["caption"], "lyrics": fewer_copies(OWNER_SONG["lyrics"]), "language": OWNER_SONG["language"],
                "bpm": OWNER_SONG["bpm"], "key": OWNER_SONG["key"], "time_signature": OWNER_SONG["time_signature"]}
        folder = fresh_folder(ENGINE.parent / "local" / "engine-check" / f"{gpu.lower()}-line-seams")
        print(check_line_seams.write(folder, line_seams.with_options(gpu=gpu).remote(song)))
        return
    if line_fix:
        from check_lyrics_sung import OWNER_SONG, fewer_copies  # imported here, as that script imports this one
        song = {"caption": OWNER_SONG["caption"], "lyrics": fewer_copies(OWNER_SONG["lyrics"]), "language": OWNER_SONG["language"],
                "bpm": OWNER_SONG["bpm"], "key": OWNER_SONG["key"], "time_signature": OWNER_SONG["time_signature"]}
        result = line_fixes.with_options(gpu=gpu).remote(song)
        folder = fresh_folder(ENGINE.parent / "local" / "engine-check" / f"{gpu.lower()}-line-fix")
        (folder / "engine.log").write_text(result.get("log", ""))
        if "failed" in result:
            print(f"Failed: {json.dumps(result['failed'])[:2000]}\nLog: {folder / 'engine.log'}")
            return
        (folder / "tries.json").write_text(json.dumps(result["tries"], indent=1))
        (folder / "events.jsonl").write_text("".join(json.dumps(event) + "\n" for event in result["events"]))
        summary = check_line_fix.summary(result["tries"])
        (folder / "summary.txt").write_text(summary + "\n")
        print(summary)
        print(f"Every try, the events, the log and the summary: {folder}")
        return
    if name_line:
        result = name_lines.with_options(gpu=gpu).remote()
        folder = fresh_folder(ENGINE.parent / "local" / "engine-check" / f"{gpu.lower()}-name-line")
        (folder / "engine.log").write_text(result.get("log", ""))
        if "failed" in result:
            print(f"Failed: {json.dumps(result['failed'])[:2000]}\nLog: {folder / 'engine.log'}")
            return
        (folder / "takes.json").write_text(json.dumps(result["takes"], indent=1))
        (folder / "events.jsonl").write_text("".join(json.dumps(event) + "\n" for event in result["events"]))
        summary = check_name_line.summary(result["takes"])
        (folder / "summary.txt").write_text(summary + "\n")
        print(summary)
        print(f"Every take's count, the events, the log and the summary: {folder}")
        return
    if writings:
        result = writing.with_options(gpu=gpu).remote({"sets": chip_ideas(), "writings": writings}, memory)
        folder = fresh_folder(ENGINE.parent / "local" / "lyrics-check" / f"{gpu.lower()}-chips{f'-{memory}gb' if memory else ''}")
        (folder / "results.json").write_text(json.dumps(result.get("results", []), indent=1, ensure_ascii=False))
        (folder / "log.txt").write_text(result.get("log", ""))
        if not result.get("results"):
            print(f"No results: {folder / 'log.txt'}")
            return
        summary = writing_summary(result["results"], writings)
        (folder / "summary.txt").write_text(summary + "\n")
        print(summary)
        print(f"Every writing, the log and the summary: {folder}")
        return
    if restyle or making:
        function = restyles.with_options(gpu=gpu) if restyle else making_songs.with_options(gpu=gpu)
        result = function.remote(restyle_covers, restyle_noises) if restyle else function.remote()
        folder = fresh_folder(ENGINE.parent / "local" / "engine-check" / f"{gpu.lower()}-{'restyle' if restyle else 'making'}")
        (folder / "engine.log").write_text(result.get("log", ""))
        if not result.get("report"):
            print(f"Failed: {json.dumps(result.get('failed', ''))[:2000]}\nLog: {folder / 'engine.log'}")
            return
        (folder / "report.json").write_text(json.dumps(result["report"], indent=1, ensure_ascii=False))
        for file_name, data in result["files"].items():
            (folder / file_name).write_bytes(data)
        summary = (check_restyle.summary if restyle else making_summary)(result["report"])
        (folder / "summary.txt").write_text(summary + "\n")
        print(summary)
        print(f"Takes, report, log and summary: {folder}")
        return
    if example_songs:
        # Some made again go beside the kept ones, never over them: the site is built from those (site/src/examples.ts).
        titles = [title for title in example_titles.split("|") if title]
        result = songs_for_the_examples.with_options(gpu=gpu).remote(titles)
        folder = fresh_folder(ENGINE.parent / "local" / "example-songs" / "more") if titles else fresh_folder(ENGINE.parent / "local" / "example-songs")
        (folder / "engine.log").write_text(result.get("log", ""))
        if "failed" in result:
            print(f"Failed: {json.dumps(result['failed'])[:2000]}\nLog: {folder / 'engine.log'}")
            return
        (folder / "events.jsonl").write_text("".join(json.dumps(event) + "\n" for event in result["events"]))
        (folder / "picks.json").write_text(json.dumps(result["picks"], indent=1, ensure_ascii=False))
        for file_name, data in result["files"].items():
            (folder / file_name).write_bytes(data)
        for pick in result["picks"]:
            sung = [take["lines_sung"] for take in pick["takes"]]
            print(f"{pick['title']}: kept {pick['kept']}" + ("" if pick["instrumental"] else f", lines sung by take {sung} of {pick['lines']}"))
        print(f"Kept takes, picks, events and log: {folder}")
        return
    if store_songs:
        result = songs_for_the_stores.with_options(gpu=gpu).remote()
        folder = fresh_folder(ENGINE.parent / "local" / "store-screens" / "songs")
        (folder / "engine.log").write_text(result.get("log", ""))
        if "failed" in result:
            print(f"Failed: {json.dumps(result['failed'])[:2000]}\nLog: {folder / 'engine.log'}")
            return
        (folder / "events.jsonl").write_text("".join(json.dumps(event) + "\n" for event in result["events"]))
        (folder / "ideas.json").write_text(json.dumps(result["ideas"], indent=1))
        for file_name, data in result["files"].items():
            (folder / file_name).write_bytes(data)
        print(f"{len(result['files'])} songs and events: {folder}")
        return
    if lyrics_only:
        return _report_lyrics(gpu, lyrics.with_options(gpu=gpu).remote())
    if redo_lines:
        # The song that loses lines, imported here, as check_lyrics_sung.py imports this one.
        from check_lyrics_sung import OWNER_SONG, fewer_copies
        song = {"caption": OWNER_SONG["caption"], "lyrics": fewer_copies(OWNER_SONG["lyrics"]), "language": OWNER_SONG["language"],
                "bpm": OWNER_SONG["bpm"], "key": OWNER_SONG["key"], "time_signature": OWNER_SONG["time_signature"]}
        folder = fresh_folder(ENGINE.parent / "local" / "engine-check" / f"{gpu.lower()}-redo-lines")
        print(check_redo_lines.write(folder, line_redos.with_options(gpu=gpu).remote(song)))
        print(f"Takes, redos, events, log, summary and listen.md: {folder}")
        return
    result = check.with_options(gpu=gpu).remote(memory or None, text_model or None, line_timing, redo)
    name = f"{gpu.lower()}-{f'{memory}gb' if memory else 'full'}" + (f"-{text_model}" if text_model else "")
    folder = fresh_folder(ENGINE.parent / "local" / "engine-check" / name)
    (folder / "engine.log").write_text(result.get("log", ""))
    if "failed" in result:
        print(f"Install failed: {result['failed']}\nLog: {folder / 'engine.log'}")
        return
    (folder / "events.jsonl").write_text("".join(json.dumps(event) + "\n" for event in result["events"]))
    for file_name, data in result["files"].items():
        (folder / file_name).write_bytes(data)
    disk = result["disk"]
    summary = "\n".join([
        check_songs.summary(result["songs"], result["events"]),
        f"\nOn disk: {disk['set_up'] / 1e9:.1f} GB set up, then {disk['in_all'] / 1e9:.1f} GB with the models "
        f"({disk['models'] / 1e9:.1f} GB: {', '.join(disk['model_folders'])})",
        *(f"line timing: {json.dumps(song)}" for song in result.get("line_timing") or []),
        *(f"redo: {json.dumps(entry, ensure_ascii=False)}" for entry in result.get("redo") or []),
    ])
    # Kept with the songs: the numbers the notes quote come from here.
    (folder / "summary.txt").write_text(summary + "\n")
    print(summary)
    print(f"Songs, events, log and summary: {folder}")


def _report_lyrics(gpu: str, result: dict) -> None:
    folder = fresh_folder(ENGINE.parent / "local" / "lyrics-check" / gpu.lower())
    (folder / "results.json").write_text(json.dumps(result.get("results", []), indent=1, ensure_ascii=False))
    (folder / "log.txt").write_text(result.get("log", ""))
    rows = result.get("results", [])
    if not rows:
        print(f"No results: {folder / 'log.txt'}")
        return
    key = lambda row: (row["text_model"], row["temperature"], row["locked"], row.get("phrasing", "{idea}"))
    for configuration in sorted({key(row) for row in rows}):
        model, temperature, locked, phrasing = configuration
        mine = [row for row in rows if key(row) == configuration]
        right = sum(row["language"] == row["expected"] for row in mine)
        seconds = sum(row["seconds"] for row in mine) / len(mine)
        print(f"{model[-4:]} t{temperature} {'locked' if locked else 'free'} \"{phrasing}\": language right {right}/{len(mine)},"
              f" {seconds:.1f} s each")
    print(f"Every caption and lyric: {folder / 'results.json'}")


def making_summary(report: dict) -> str:
    """The share of writings that kept the name, by phrasing and by name; each pair's vocal pitch by tag;
    each instrumental's length and ending."""
    lines = ["Names kept as typed (accents dropped in brackets), of the writings:"]
    for phrasing in sorted({entry["phrasing"] for entry in report["names"]}):
        mine = [entry for entry in report["names"] if entry["phrasing"] == phrasing]
        kept = sum(bool(entry.get("as_typed")) for entry in mine)
        plain = sum(bool(entry.get("unaccented")) for entry in mine)
        lines.append(f"  \"{phrasing}\": {kept} of {len(mine)} ({plain})")
        for name in dict.fromkeys(entry["name"] for entry in mine):
            of_name = [entry for entry in mine if entry["name"] == name]
            lines.append(f"    {name}: {sum(bool(entry.get('as_typed')) for entry in of_name)} of {len(of_name)}")
    lines.append("Vocal pitch (Hz), female tag against male, same idea, seed and words:")
    voices = {(entry["idea"], entry["seed"], entry["voice"]): entry["vocals_pitch_hz"] for entry in report["voices"]}
    higher = 0
    pairs = sorted({(idea, seed) for idea, seed, _ in voices})
    for idea, seed in pairs:
        female, male = voices.get((idea, seed, "female vocal")), voices.get((idea, seed, "male vocal"))
        followed = female is not None and male is not None and female > 1.2 * male
        higher += followed
        lines.append(f"  {idea[:40]} seed {seed}: female {female}, male {male}{'  (followed)' if followed else ''}")
    lines.append(f"  followed in {higher} of {len(pairs)} pairs (female above 1.2 times the male)")
    lines.append("Instrumentals (before the engine's fade): seconds asked → made, the last second against the middle:")
    for entry in report["instrumentals"]:
        lines.append(f"  {entry['name']}: " + (entry["failed"] if "failed" in entry else
                                                f"{entry['asked_seconds']} → {entry['seconds']} s, last second {entry['last_second_db']:+.1f} dB"))
    return "\n".join(lines)


def fresh_folder(folder: Path) -> Path:
    """An empty folder for this run. The last run's moves beside it under its date, never deleted:
    the docs quote numbers from runs, and the files behind a number are kept (decided 2026-11-04)."""
    if folder.exists():
        made = datetime.fromtimestamp(folder.stat().st_mtime)
        folder.rename(folder.with_name(f"{folder.name}-{made:%Y-%m-%d-%H%M}"))
    folder.mkdir(parents=True)
    return folder
