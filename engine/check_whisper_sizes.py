"""Which Whisper size is enough to tell which lyric lines a take skipped, for the in-app check of every
take (docs/features/lyrics.md › Next: every take checked).

The kept takes of the lyrics check (local/lyrics-check/<run>/*.flac, with their lyrics in plan.json) were
heard by Whisper large-v3-turbo there; those transcripts are the ground truth. A rented card hears the
same takes again with each smaller size, and this Mac measures, with check_lyrics_sung's matcher, how
each size's per-line verdict (sung, or never sung) agrees with the large model's, and how long each
size takes per take. Smaller is what a person's computer can afford to download and run.

From music/ (uv and the Modal tool stay in local/, which git ignores):
    UV_CACHE_DIR=local/uv-cache UV_PYTHON_INSTALL_DIR=local/python local/tools/uvx --python 3.12 \\
      --with 'cbor2<6' modal run engine/check_whisper_sizes.py --runs owner-song-six-seeds,owner-song-longer
adding --sizes base,small,medium,large-v3-turbo and --gpu A10G. Transcripts, times, results.json and
summary.txt land in local/whisper-sizes/<date>/.
"""
from __future__ import annotations

import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

ENGINE = Path(__file__).resolve().parent
MUSIC = ENGINE.parent
LYRICS_CHECK = MUSIC / "local" / "lyrics-check"
OUT = MUSIC / "local" / "whisper-sizes"
TRUTH = "large-v3-turbo"  # check_lyrics_sung.WHISPER_MODEL


def takes_of(runs: list[str]) -> list[dict]:
    """Every take of the runs with a lyrics record and a transcript by the large model."""
    takes = []
    for run in runs:
        folder = LYRICS_CHECK / run
        plan = json.loads((folder / "plan.json").read_text())
        for song in plan["songs"]:
            audio, heard = folder / f"{song['name']}.flac", folder / f"{song['name']}.whisper.json"
            if audio.exists() and heard.exists():
                takes.append({"run": run, "name": song["name"], "lyrics": song["lyrics"], "language": plan["language"],
                              "audio": audio, "truth": heard})
    return takes


# --- On the card: hear each take with each size ---------------------------------------------------

import modal  # noqa: E402

image = modal.Image.debian_slim(python_version="3.12").pip_install("openai-whisper", "soundfile", "torchaudio", "transformers", "accelerate")
app = modal.App("music-whisper-sizes", image=image)


@app.function(gpu="A10G", memory=16 * 1024, timeout=60 * 60)
def hear(takes: list[dict], sizes: list[str]) -> dict:
    """{name: {size: {"transcript": ..., "seconds": ...}}}, each take heard as check_lyrics_sung.hear hears it."""
    import io

    import soundfile
    import torch
    import torchaudio
    import whisper

    heard: dict[str, dict] = {take["name"]: {} for take in takes}
    for size in sizes:
        # "transformers": Hugging Face's own Whisper large-v3-turbo, the one download source the app already
        # uses, through its pipeline with word times; against openai-whisper's decoding of the same weights.
        if size == "transformers":
            from transformers import pipeline

            recogniser = pipeline("automatic-speech-recognition", model="openai/whisper-large-v3-turbo", torch_dtype=torch.float16,
                                  device="cuda", return_timestamps="word", chunk_length_s=30)
        else:
            model = whisper.load_model(size)
        for take in takes:
            samples, rate = soundfile.read(io.BytesIO(take["flac"]), dtype="float32", always_2d=True)
            mono = torchaudio.functional.resample(torch.from_numpy(samples.mean(axis=1)), rate, whisper.audio.SAMPLE_RATE)
            started = time.perf_counter()
            if size == "transformers":
                result = recogniser({"raw": mono.numpy(), "sampling_rate": whisper.audio.SAMPLE_RATE},
                                    generate_kwargs={"language": take["language"], "task": "transcribe"})
                words = [{"word": chunk["text"], "start": float(chunk["timestamp"][0] or 0.0), "end": float(chunk["timestamp"][1] or chunk["timestamp"][0] or 0.0),
                          "probability": 0.0} for chunk in result.get("chunks", [])]
                segments = [{"start": words[0]["start"] if words else 0.0, "end": words[-1]["end"] if words else 0.0, "text": result["text"], "words": words}]
                text = result["text"]
            else:
                result = model.transcribe(mono.numpy(), language=take["language"], word_timestamps=True, condition_on_previous_text=False)
                segments = [{"start": float(segment["start"]), "end": float(segment["end"]), "text": segment["text"],
                             "words": [{"word": word["word"], "start": float(word["start"]), "end": float(word["end"]),
                                        "probability": round(float(word["probability"]), 3)} for word in segment.get("words", [])]}
                            for segment in result["segments"]]
                text = result["text"]
            seconds = time.perf_counter() - started
            heard[take["name"]][size] = {"transcript": {"text": text, "segments": segments}, "seconds": round(seconds, 1)}
        if size == "transformers":
            del recogniser
        else:
            del model
        torch.cuda.empty_cache()
    return heard


# --- On this Mac: compare each size's verdicts with the large model's ------------------------------

def verdicts(lyrics: str, transcript: dict) -> dict[str, int]:
    """How many times each distinct line was sung, by the matcher (check_lyrics_sung.measure)."""
    sys.path.insert(0, str(ENGINE))
    from check_lyrics_sung import measure

    return {line["text"]: line["sung"] for line in measure(lyrics, transcript)["lines"]}


def compare(takes: list[dict], heard: dict, sizes: list[str]) -> dict:
    """Per size: of the lines the large model found never sung, how many the size finds too; how many lines
    it calls never sung that the large model heard (false alarms); the time per take."""
    results = {size: {"never_sung_found": 0, "never_sung_missed": 0, "false_alarms": 0, "lines": 0, "seconds": []} for size in sizes}
    for take in takes:
        truth = verdicts(take["lyrics"], json.loads(take["truth"].read_text()))
        for size in sizes:
            found = heard[take["name"]].get(size)
            if not found:
                continue
            mine = verdicts(take["lyrics"], found["transcript"])
            for text, sung in truth.items():
                results[size]["lines"] += 1
                if sung == 0 and mine.get(text, 0) == 0:
                    results[size]["never_sung_found"] += 1
                elif sung == 0:
                    results[size]["never_sung_missed"] += 1
                elif mine.get(text, 0) == 0:
                    results[size]["false_alarms"] += 1
            results[size]["seconds"].append(found["seconds"])
    return results


def summary(results: dict, takes: int) -> str:
    lines = [f"{takes} takes; the large model's verdict per distinct line is the truth (a line never sung in a take).",
             "size | lines | never-sung found | never-sung missed | false alarms | seconds a take (median, most)"]
    for size, result in results.items():
        seconds = sorted(result["seconds"])
        median = seconds[len(seconds) // 2] if seconds else 0
        lines.append(f"{size} | {result['lines']} | {result['never_sung_found']} | {result['never_sung_missed']} | "
                     f"{result['false_alarms']} | {median}, {seconds[-1] if seconds else 0}")
    return "\n".join(lines)


@app.local_entrypoint()
def main(runs: str = "owner-song-six-seeds,owner-song-longer", sizes: str = "base,small,medium,large-v3-turbo", gpu: str = "A10G"):
    import card_runs  # here only: the card's machine needs no copy of it

    card_runs.allow("check_whisper_sizes.py")
    wanted = [size.strip() for size in sizes.split(",") if size.strip()]
    takes = takes_of([run.strip() for run in runs.split(",") if run.strip()])
    if not takes:
        raise SystemExit("no takes with a transcript in those runs")
    print(f"{len(takes)} takes to hear with {', '.join(wanted)}")
    sent = [{"name": take["name"], "language": take["language"], "flac": take["audio"].read_bytes()} for take in takes]
    heard = hear.with_options(gpu=gpu).remote(sent, wanted)
    folder = OUT / datetime.now(timezone.utc).strftime("%Y-%m-%dT%H%M%SZ")
    folder.mkdir(parents=True)
    for take in takes:
        for size, found in heard[take["name"]].items():
            (folder / f"{take['name']}.{size}.json").write_text(json.dumps(found, ensure_ascii=False))
    results = compare(takes, heard, wanted)
    (folder / "results.json").write_text(json.dumps({"runs": runs, "sizes": wanted, "takes": [t["name"] for t in takes], "results": results}, indent=1))
    text = summary(results, len(takes))
    (folder / "summary.txt").write_text(text + "\n")
    print(text)
    print(f"Transcripts, results and summary: {folder}")
