"""Runs the song engine for the app: python -m music_engine --models-folder <folder>.

Run by ACE-Step's own Python environment, which the installer sets up (engine/install.py)."""
import argparse
import collections
import functools
import dataclasses
import logging
import os
import queue
import sys
import threading
from pathlib import Path
from typing import IO, Callable

from .protocol import BadRequest, Cancel, Events, FixLine, Hear, MakeSong, RedoPart, Restyle, Shutdown, parse_request, request_id_of

log = logging.getLogger("music_engine")


def _quiet_ace_step() -> None:
    """ACE-Step logs each song's idea, caption and lyrics at its info and debug levels (loguru, whose own
    handler writes everything to standard error: the app's engine.log), and a feedback report may carry the
    end of that log. Only its warnings and errors go there; our own lines (music_engine) never hold words."""
    try:
        from loguru import logger
    except ImportError:  # the tests' stand-in ACE-Step has no loguru
        return
    logger.remove()
    # diagnose would print each frame's local values in a traceback (a prompt, the lyrics), which ERROR passes.
    logger.add(sys.stderr, level="WARNING", backtrace=False, diagnose=False)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="music_engine", description="The music app's song engine")
    parser.add_argument("--models-folder", required=True, type=Path, help="where the models are, or go")
    # For comparing lyrics and speed (the text experiment); the app leaves it to the engine.
    parser.add_argument("--text-model", choices=("acestep-5Hz-lm-0.6B", "acestep-5Hz-lm-1.7B"))
    args = parser.parse_args(argv)
    logging.basicConfig(stream=sys.stderr, level=logging.INFO, format="%(asctime)s music_engine %(message)s")
    _quiet_ace_step()
    events = Events(_take_over_standard_output())
    args.models_folder.mkdir(parents=True, exist_ok=True)
    os.environ["ACESTEP_CHECKPOINTS_DIR"] = str(args.models_folder.resolve())

    # ACE-Step loads only now, after standard output is taken over, so its prints can't reach it.
    from .acestep_engine import EngineFailed, UnsupportedComputer, load_engine, read_computer
    from .computer import settings_for
    from .models import ModelDownloadFailed, download_missing_models

    try:
        computer, tier = read_computer()
    except UnsupportedComputer as error:
        events.send("failed", error=error.error, message=str(error))
        return 2
    settings = settings_for(computer, tier)
    if args.text_model:
        settings = dataclasses.replace(settings, text_model=args.text_model)
    try:
        download_warnings = download_missing_models(args.models_folder, settings.text_model, events.send, computer.kind)
        events.send("loading", stage="engine", fraction=None)
        engine = load_engine(args.models_folder, computer, settings)
        engine.warnings.extend(download_warnings)
    except ModelDownloadFailed as error:
        log.exception("models_download_failed")
        events.send("failed", error="models_download_failed", message=str(error))
        return 3
    except Exception as error:
        log.exception("engine_load_failed")
        code = "engine_load_failed" if isinstance(error, EngineFailed) else "engine_crashed"
        events.send("failed", error=code, message=f"{type(error).__name__}: {error}")
        return 4
    described = {key: value for key, value in dataclasses.asdict(engine.settings).items() if key != "warnings"}
    events.send("ready", computer=dataclasses.asdict(computer), settings=described, warnings=engine.warnings)
    # Windows reads a pipe in its old code page unless told: accents and Chinese came out garbled, and
    # a curly quote stopped the reading for good (review, 2026-11-02). The app writes UTF-8.
    sys.stdin.reconfigure(encoding="utf-8")
    return serve(engine, events, sys.stdin)


def serve(engine, events: Events, requests: IO[str]) -> int:
    """Makes the songs asked for, one at a time; reads requests on another thread, so a cancel
    arrives while a song is being made. A song's lyric timing runs after it, once no other song
    waits, so the person hears a song as soon as it's made; a song asked for while a timing runs
    waits for that one (about 20 s on a Mac), since a pass of the sound model can't be stopped. A hearing
    the app asks for (a filed take checked by the recognizer) is such a job too, after the timings."""
    # Loaded before the reader below blocks on our input: on Windows, a native library first loaded while it does can
    # wait for that read forever (numpy's OpenBLAS asks about the program's input as it loads), which hung every song
    # at its ending fade (song_end.py) on GitHub's Windows (2026-11-18). The recognizer's code too (hearing.py › preload).
    import numpy  # noqa: F401
    import soundfile  # noqa: F401
    hearer = getattr(engine, "hearer", None)
    if hearer is not None:
        hearer.preload()

    waiting: queue.Queue[MakeSong | RedoPart | Restyle | FixLine | Hear | Shutdown] = queue.Queue()
    cancelled: set[str] = set()
    cancelled_lock = threading.Lock()

    def read_requests() -> None:
        try:
            for line in requests:
                if not line.strip():
                    continue
                try:
                    request = parse_request(line)
                except BadRequest as error:
                    # Named when it can be, so the app ends that song rather than waiting for it.
                    events.send("failed", error="bad_request", message=str(error), request_id=request_id_of(line))
                    continue
                if isinstance(request, Cancel):
                    with cancelled_lock:
                        cancelled.add(request.request_id)
                else:
                    waiting.put(request)
        except Exception as error:  # input that can't be read: say so and stop, rather than hang
            log.exception("requests_unreadable")
            events.send("failed", error="requests_unreadable", message=f"{type(error).__name__}: {error}")
        finally:
            waiting.put(Shutdown())  # the app closed our input, or it can't be read

    threading.Thread(target=read_requests, name="requests", daemon=True).start()
    # Jobs for idle moments, in order, each answered with an event carrying "lines" (and, for a hearing, what it found);
    # a job with no event (None) answers nothing, as Fix this line's preparing doesn't.
    later: collections.deque[tuple[str, str | None, Callable[[], dict]]] = collections.deque()
    while True:
        try:
            request = waiting.get(block=not later)
        except queue.Empty:
            request_id, event, job = later.popleft()
            fields = _later(job, event or "prepare_line_fix", request_id)
            if event is not None:
                events.send(event, request_id=request_id, **fields)
            continue
        if isinstance(request, Shutdown):
            return 0
        if isinstance(request, Hear):
            later.append((request.request_id, "song_heard", functools.partial(heard_fields, engine, request, later.append)))
            continue
        request_id = request.request_id

        def is_cancelled() -> bool:
            with cancelled_lock:
                return request_id in cancelled

        def report(event: str, **fields) -> None:
            events.send(event, request_id=request_id, **fields)

        if isinstance(request, FixLine):
            _fix_one(engine, request, is_cancelled, events)
            with cancelled_lock:
                cancelled.discard(request_id)
            continue
        time_lines = _make_one(engine, request, report, is_cancelled, events)
        if time_lines and getattr(request, "time_lines", True):
            later.append((request_id, "song_lines", functools.partial(lines_fields, time_lines)))
        elif time_lines:  # a take made in the background: no timing to wait behind; the hearing times its lines
            events.send("song_lines", request_id=request_id, lines=None)
        with cancelled_lock:
            cancelled.discard(request_id)


def lines_fields(time_lines: Callable[[], list | None]) -> dict:
    return {"lines": time_lines()}


def heard_fields(engine, request: Hear, then: Callable[[tuple[str, str | None, Callable[[], dict]]], None]) -> dict:
    """What the take was heard to sing; and, for a take that shows Fix this line, its basics worked out in the next idle
    moment, so a press doesn't wait for them (line_fix.py › prepare)."""
    heard = engine.hear(request)
    from .line_fix import offers_a_fix, prepare
    if heard.lines and offers_a_fix(heard.lines):
        then((request.request_id, None, lambda: prepare(Path(request.file)) or {}))
    return {"lines": heard.lines, "mostly_unheard": heard.mostly_unheard, "little_singing": heard.little_singing, "unmarked_lines": heard.unmarked}


def _later(job: Callable[[], dict], event: str, request_id: str) -> dict:
    """A later job's event fields; on a bug in judging the times or the hearing, none: the song stays, unmarked."""
    try:
        return job()
    except Exception:
        log.exception("%s_crashed request=%s", event, request_id)
        return {"lines": None}


def _make_one(engine, request: MakeSong | RedoPart | Restyle, report, is_cancelled, events: Events) -> Callable[[], list | None] | None:
    """Makes one song; returns its lyric timing, to run later, when it has one."""
    from .acestep_engine import SongCancelled, SongFailed

    if is_cancelled():
        events.send("cancelled", request_id=request.request_id)
        return None
    try:
        make = engine.redo_part if isinstance(request, RedoPart) else engine.restyle if isinstance(request, Restyle) else engine.make_song
        done, time_lines = make(request, report, is_cancelled)
    except SongCancelled:
        events.send("cancelled", request_id=request.request_id)
    except SongFailed as error:
        log.exception("make_song_failed request=%s code=%s", request.request_id, error.code)
        events.send("failed", error=error.code, message=str(error), request_id=request.request_id)
    except Exception as error:  # a bug: say so and keep serving the next songs
        log.exception("make_song_crashed request=%s", request.request_id)
        events.send("failed", error="make_song_crashed", message=f"{type(error).__name__}: {error}",
                    request_id=request.request_id)
    else:
        events.send("song_done", request_id=request.request_id, **done)
        return time_lines
    return None


def _fix_one(engine, request: FixLine, is_cancelled, events: Events) -> None:
    """Fix this line (line_fix.py): answered `line_fixed` with the take, or `line_not_fixed`, or `failed` or `cancelled`."""
    from .acestep_engine import SongCancelled, SongFailed

    if is_cancelled():
        events.send("cancelled", request_id=request.request_id)
        return
    try:
        outcome = engine.fix_line(request, is_cancelled)
    except SongCancelled:
        events.send("cancelled", request_id=request.request_id)
    except SongFailed as error:
        log.exception("fix_line_failed request=%s code=%s", request.request_id, error.code)
        events.send("failed", error=error.code, message=str(error), request_id=request.request_id)
    except Exception as error:  # a bug: say so and keep serving the next songs
        log.exception("fix_line_crashed request=%s", request.request_id)
        events.send("failed", error="fix_line_crashed", message=f"{type(error).__name__}: {error}", request_id=request.request_id)
    else:
        if outcome.fixed:
            events.send("line_fixed", request_id=request.request_id, output_file=request.output_file, copy_line=outcome.copy_line, fit=outcome.fit)
        else:
            events.send("line_not_fixed", request_id=request.request_id)


def _take_over_standard_output() -> IO[str]:
    """Keeps standard output for events: anything else printed there, by ACE-Step or by C code
    under it, goes to standard error, so a stray line can't break the app's reading."""
    events_out = os.fdopen(os.dup(1), "w", encoding="utf-8", buffering=1)
    os.dup2(2, 1)
    sys.stdout = sys.stderr
    return events_out


if __name__ == "__main__":
    sys.exit(main())
