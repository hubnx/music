"""How often the best take first's guard would fire on takes known to be good (docs/features/making-songs.md ›
the best take first). The guard makes a take again when the recognizer heard little of its singing; a false fire
costs up to two extra takes, about 100 s of a Mac's work, on battery too. Every kept take with singing is heard again
on a rented card exactly as the engine hears it (hearing.py › Hearer), and this Mac scores two triggers on each:
  - lines: more than half the lines unheard (hearing.py › UNHEARD_AT_MOST), the engine's mostly_unheard;
  - words: the recognizer's words fewer than a share of the lyrics' sung words, whatever they matched. A song heard
    in the wrong language still comes back full of words; a take with no voice, or one buried, comes back nearly empty.
The kept instrumentals, heard against a song's lyrics, are the takes with no singing: a trigger must fire on them.

The kept takes: the site's example songs, the store songs, the demo video's, the full engine check's (English,
Spanish and Japanese) and the redone lines' (local/…, each with its lyrics in its run's events or records).

From music/ (uv and the Modal tool stay in local/, which git ignores):
    UV_CACHE_DIR=local/uv-cache UV_PYTHON_INSTALL_DIR=local/python local/tools/uvx --python 3.12 \\
      --with 'cbor2<6' modal run engine/check_singing_heard.py
adding --gpu A10G when no L4 is free; --measure-only scores the last run's transcripts again on this Mac, with no card.
Transcripts, results.json and summary.txt land in local/engine-check/singing-heard/.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ENGINE = Path(__file__).resolve().parent
LOCAL = ENGINE.parent / "local"
OUT = LOCAL / "engine-check" / "singing-heard"
MATCHED_SHARES = (0.03, 0.05, 0.1, 0.15)  # the words trigger (the lyrics' words heard in order), tried at each


def song_texts(run: Path) -> dict[str, dict]:
    """Each take's lyrics and language, from its run's engine events."""
    texts = {}
    for line in (run / "events.jsonl").read_text().splitlines():
        event = json.loads(line) if line.strip() else {}
        if event.get("event") == "song_text":
            texts[event["request_id"]] = {"lyrics": event["lyrics"], "language": event["language"]}
    return texts


def kept_takes() -> list[dict]:
    """Every kept take with its lyrics: group, name, audio, lyrics, language, instrumental."""
    takes = []
    for group, folder in (("example songs", LOCAL / "example-songs"), ("example songs", LOCAL / "example-songs" / "more"),
                          ("store songs", LOCAL / "store-screens" / "songs"), ("engine check", LOCAL / "engine-check" / "a10g-full")):
        texts = song_texts(folder)
        for audio in sorted(folder.glob("*.flac")):
            name = audio.stem.removesuffix("-redo")  # a redone part keeps its take's lyrics
            if name in texts:
                takes.append({"group": group, "name": f"{folder.name}/{audio.stem}", "audio": audio, **texts[name],
                              "instrumental": texts[name]["lyrics"].strip() == "[Instrumental]"})
    for record in sorted((LOCAL / "demo-video" / "0.1.30" / "songs").glob("*.json")):
        song = json.loads(record.read_text())
        takes.append({"group": "demo video", "name": f"demo/{record.stem}", "audio": record.with_suffix(".flac"),
                      "lyrics": song["text"]["lyrics"], "language": song["text"]["language"], "instrumental": song["instrumental"]})
    for run in ("a10g-redo-lines", "a10g-redo-lines-2026-11-11-0008"):
        folder = LOCAL / "engine-check" / run
        song = json.loads((folder / "results.json").read_text())["song"]
        takes += [{"group": "redone lines", "name": f"{run}/{audio.stem}", "audio": audio, "lyrics": song["lyrics"],
                   "language": song["language"], "instrumental": False} for audio in sorted(folder.glob("*.flac"))]
    return [take for take in takes if take["audio"].exists()]


# --- On the card: hear each take as the engine does -------------------------------------------------

import modal  # noqa: E402

image = (modal.Image.debian_slim(python_version="3.12").pip_install("openai-whisper", "soundfile", "torchaudio")
         .add_local_dir(ENGINE / "music_engine", "/root/music_engine", ignore=["__pycache__", "*.pyc"]))
app = modal.App("music-singing-heard", image=image)


@app.cls(gpu="L4", memory=16 * 1024, timeout=60 * 60)
class Hearing:
    @modal.enter()
    def load(self) -> None:
        sys.path.insert(0, "/root")
        from music_engine.hearing import Hearer

        self.hearer = Hearer(Path("/root/models"), "nvidia", keep_loaded=True)

    @modal.method()
    def hear(self, takes: list[dict]) -> dict[str, dict]:
        """{name: transcript}, each take heard as Hearer.hear hears it, before its lines are matched."""
        import tempfile

        from music_engine.hearing import mono_16k, plain_torch_defaults

        heard = {}
        for take in takes:
            with tempfile.NamedTemporaryFile(suffix=".flac") as file:
                file.write(take["flac"])
                file.flush()
                with plain_torch_defaults():
                    result = self.hearer._transcribe(mono_16k(Path(file.name)), take["language"])
            # What the matcher reads, in plain numbers (Whisper's own carry NumPy's).
            heard[take["name"]] = {"text": result["text"], "segments": [
                {"start": float(segment["start"]), "end": float(segment["end"]), "text": segment["text"],
                 "words": [{"word": word["word"], "start": float(word["start"]), "end": float(word["end"]),
                            "probability": round(float(word["probability"]), 3)} for word in segment.get("words", [])]}
                for segment in result["segments"]]}
        return heard


# --- On this Mac: score the triggers -------------------------------------------------------------------

def scored(take: dict, transcript: dict) -> dict:
    sys.path.insert(0, str(ENGINE))
    from music_engine.hearing import UNHEARD_AT_MOST, little_singing, matched_share
    from music_engine.lyrics_heard import lines_heard

    lines = lines_heard(take["lyrics"], transcript)
    unheard = sum(1 for line in lines if line["sung"] == 0)
    share = matched_share(take["lyrics"], transcript)
    return {"group": take["group"], "name": take["name"], "language": take["language"], "instrumental": take["instrumental"],
            "lines": len(lines), "unheard": unheard, "lines_fire": bool(lines) and unheard > UNHEARD_AT_MOST * len(lines),
            "word_share": round(share, 3) if share is not None else None, "engine_fires": little_singing(take["lyrics"], transcript)}


def summary(rows: list[dict]) -> str:
    good = [row for row in rows if not row["instrumental"]]
    silent = [row for row in rows if row["instrumental"]]
    out = [f"{len(good)} kept takes with singing (known good), {len(silent)} instrumentals heard against a song's lyrics (no singing).",
           "", "trigger | false fires on good takes | fires on no-singing takes"]

    def line(label: str, fires) -> str:
        bad = [row for row in good if fires(row)]
        return (f"{label} | {len(bad)} of {len(good)} ({100 * len(bad) / max(len(good), 1):.1f}%)"
                f"{': ' + ', '.join(row['name'] for row in bad) if bad else ''} | {sum(1 for row in silent if fires(row))} of {len(silent)}")

    out.append(line("lines: over half unheard (mostly_unheard)", lambda row: row["lines_fire"]))
    out.append(line("the engine's little_singing (hearing.py › MATCHED_AT_LEAST)", lambda row: row["engine_fires"]))
    for share in MATCHED_SHARES:
        out.append(line(f"words: under {int(share * 100)}% of the lyrics' words heard in order", lambda row, share=share: row["word_share"] is not None and row["word_share"] < share))
    out += ["", "group | takes | lines fire | lowest word share (take)"]
    for group in dict.fromkeys(row["group"] for row in good):
        mine = [row for row in good if row["group"] == group]
        lowest = min(mine, key=lambda row: row["word_share"] if row["word_share"] is not None else 9)
        out.append(f"{group} | {len(mine)} | {sum(row['lines_fire'] for row in mine)} | {lowest['word_share']} ({lowest['name']}, {lowest['language']})")
    out += ["", "no-singing takes: " + ", ".join(f"{row['name']} {row['word_share']}" for row in silent)]
    return "\n".join(out)


def measure(takes: list[dict]) -> None:
    rows = []
    for take in takes:
        file = OUT / "transcripts" / f"{take['name'].replace('/', '__')}.json"
        if file.exists():
            rows.append(scored(take, json.loads(file.read_text())))
    (OUT / "results.json").write_text(json.dumps(rows, indent=1, ensure_ascii=False))
    text = summary(rows)
    (OUT / "summary.txt").write_text(text + "\n")
    print(text)
    print(f"Transcripts, results and summary: {OUT}")


@app.local_entrypoint()
def main(gpu: str = "L4", measure_only: bool = False):
    import card_runs  # here only: the card's machine needs no copy of it

    if not measure_only:  # --measure-only scores the last run's transcripts on this Mac, without a card
        card_runs.allow("check_singing_heard.py")
    takes = kept_takes()
    good = [take for take in takes if not take["instrumental"]]
    # The no-singing takes: each instrumental heard against the first good take's lyrics in its own group.
    for take in [take for take in takes if take["instrumental"]]:
        lyrics = next(other for other in good if other["group"] == take["group"])
        take.update(lyrics=lyrics["lyrics"], language=lyrics["language"])
    if not measure_only:
        (OUT / "transcripts").mkdir(parents=True, exist_ok=True)
        for old in (OUT / "transcripts").glob("*.json"):
            old.unlink()  # this run's transcripts only
        hearing = Hearing.with_options(gpu=gpu)()
        print(f"{len(takes)} takes to hear on an {gpu}")
        for start in range(0, len(takes), 6):  # about 100 MB a call
            batch = takes[start:start + 6]
            heard = hearing.hear.remote([{"name": take["name"], "language": take["language"], "flac": take["audio"].read_bytes()} for take in batch])
            for name, transcript in heard.items():
                (OUT / "transcripts" / f"{name.replace('/', '__')}.json").write_text(json.dumps(transcript, ensure_ascii=False))
            print(f"heard {start + len(batch)} of {len(takes)}")
    measure(takes)
