"""Makes a set of songs through the engine, as the app does, and writes what came back: the check run
on a rented card (check_on_modal.py) and on a Windows test PC. Only Python's own library.

    python check_songs.py --python <the engine's Python> --models <models folder> --out <folder>

The songs, every event (events.jsonl) and the engine's log land in --out."""
import argparse
import json
import subprocess
import sys
from pathlib import Path

ENGINE = Path(__file__).resolve().parent
# Ideas of every kind people asked other apps for, two of them in other languages.
IDEAS = [
    ("an upbeat pop song about a summer road trip", "en"),
    ("a sad country ballad about leaving home", "en"),
    ("a hip-hop track about chasing your dreams", "en"),
    ("a lullaby for my baby daughter", "en"),
    ("a birthday song for my friend Maya", "en"),
    ("an 80s synthwave song about driving at night", "en"),
    ("a rock anthem for my soccer team", "en"),
    ("a Christmas song about snow and family", "en"),
    ("a love song in Spanish", "es"),
    ("a Japanese anime opening about friendship", "ja"),
]


def songs_to_make(ace_step: Path) -> list[dict]:
    reference = json.loads((ace_step / "examples/text2music/example_05.json").read_text(encoding="utf-8"))
    return [{"idea": idea} for idea, _ in IDEAS] + [
        {"idea": "a calm piano piece for studying", "instrumental": True},
        # The speed test's song and length, so its times compare
        {"idea": reference["caption"], "lyrics": reference["lyrics"], "length_seconds": 200},
    ]


def make(python: str, models: Path, out: Path, songs: list[dict], extra_args: list[str] | None = None,
         environment: dict | None = None, follow_ups=None, hear: bool = False) -> list[dict]:
    """Every event the engine sent; it stops at the first song that doesn't finish. follow_ups, given
    the events so far, returns more requests for the same session (check_on_modal.py --redo). hear: each
    sung song then heard by the recognizer, as the app asks once a take is filed, which also waits for
    every song's line times (they come before the hearings), so none is lost when the engine closes."""
    out.mkdir(parents=True, exist_ok=True)
    events: list[dict] = []
    with open(out / "engine.log", "w") as log:
        engine = subprocess.Popen([python, "-m", "music_engine", "--models-folder", str(models), *(extra_args or [])],
                                  cwd=ENGINE, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log, text=True,
                                  encoding="utf-8", env=environment)

        def until(*names: str) -> str:
            for line in engine.stdout:
                events.append(json.loads(line))
                if events[-1]["event"] in names:
                    return events[-1]["event"]
            return "stopped"

        if until("ready", "failed") == "ready":
            for number, song in enumerate(songs, 1):
                engine.stdin.write(json.dumps({"type": "make_song", "request_id": f"song-{number}",
                                               "output_file": str(out / f"song-{number}.flac"), **song}) + "\n")
                engine.stdin.flush()
                if until("song_done", "failed", "cancelled") != "song_done":
                    break
            for request in follow_ups(events) if follow_ups else []:
                engine.stdin.write(json.dumps(request) + "\n")
                engine.stdin.flush()
                until("song_done", "failed", "cancelled")
            texts = {event["request_id"]: event for event in events if event["event"] == "song_text"}
            sung = [event["request_id"] for event in events if event["event"] == "song_done" and event["request_id"] in texts
                    and texts[event["request_id"]]["lyrics"].strip() != "[Instrumental]"] if hear else []
            for request_id in sung:
                text = texts[request_id]
                engine.stdin.write(json.dumps({"type": "hear", "request_id": request_id, "file": str(out / f"{request_id}.flac"),
                                               "lyrics": text["lyrics"], "language": text["language"]}) + "\n")
                engine.stdin.flush()
            for _ in sung:
                until("song_heard")
        engine.stdin.close()
        engine.wait(timeout=120)
    (out / "events.jsonl").write_text("".join(json.dumps(event) + "\n" for event in events), encoding="utf-8")
    return events


def summary(songs: list[dict], events: list[dict]) -> str:
    lines = [json.dumps(event) for event in events if event["event"] in ("ready", "failed")]
    texts = {event["request_id"]: event for event in events if event["event"] == "song_text"}
    # Each song's line times come in their own event since 0.1.8 (song_lines; None: judged implausible);
    # read from song_done, as this did until 2026-11-12, every song showed "timed 0".
    timings = {event["request_id"]: event.get("lines") for event in events if event["event"] == "song_lines"}
    hearings = {event["request_id"]: event.get("lines") for event in events if event["event"] == "song_heard"}
    for event in events:
        if event["event"] != "song_done":
            continue
        text = texts.get(event["request_id"], {})
        asked = songs[int(event["request_id"].split("-")[1]) - 1]["idea"][:70]
        sung = [line for line in text.get("lyrics", "").splitlines() if line.strip() and not line.startswith("[")]
        timed = [line for line in timings.get(event["request_id"], event.get("lines")) or [] if line["start"] is not None]
        untimed = event["request_id"] in timings and timings[event["request_id"]] is None
        heard = hearings.get(event["request_id"]) or []
        heard_timed = sum(1 for line in heard if line["passes"])
        never_sung = sum(1 for line in heard if line.get("sung") == 0)
        lines += [f'\n## {event["request_id"]} "{asked}": {event["length_seconds"]:.0f} s long, {event["seconds"]}',
                  f'bpm {text.get("bpm")}, key {text.get("key")}, language {text.get("language")}',
                  "lyrics: " + " / ".join(sung[:4])[:220],
                  # Whether the lyrics can follow the singing: how many sung lines were timed, and the first few.
                  ("UNTIMED by ACE-Step: judged implausible" if untimed else
                   f"timed {len(timed)} of {len(sung)} lines: "
                   + " · ".join(f'{line["start"]:.1f}–{line["end"]:.1f} s "{line["text"][:30]}"' for line in timed[:3])),
                  *([f"heard: {heard_timed} of {len(heard)} lines timed by the recognizer, {never_sung} never sung"] if heard else [])]
    return "\n".join(lines)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Makes the check's songs through the engine")
    parser.add_argument("--python", required=True, help="the engine's Python, from install.py's last event")
    parser.add_argument("--models", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    # <ACE-Step>/.venv/bin/python or .venv\Scripts\python.exe; not resolved, as on Linux and Macs it
    # links to uv's own Python, outside ACE-Step's folder.
    ace_step = Path(args.python).absolute().parents[2]
    songs = songs_to_make(ace_step)
    print(summary(songs, make(args.python, args.models, args.out, songs)))
    sys.exit(0)
