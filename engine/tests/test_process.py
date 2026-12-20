"""The engine as the app runs it: a separate process, JSON lines in and out."""
import os
import sys
from pathlib import Path

import pytest

from engine_conversation import Conversation

ENGINE = Path(__file__).resolve().parent.parent


def start_engine(models: Path, **stand_in) -> Conversation:
    environment = {**os.environ, "PYTHONPATH": f"{ENGINE}{os.pathsep}{ENGINE / 'tests' / 'stand_in'}", **stand_in}
    return Conversation([sys.executable, "-m", "music_engine", "--models-folder", str(models)], env=environment)


@pytest.fixture
def start(tmp_path):
    engines = []

    def started(**stand_in) -> Conversation:
        engines.append(start_engine(tmp_path / "models", **stand_in))
        return engines[-1]
    yield started
    for engine in engines:
        if engine.process.poll() is None:
            engine.process.kill()


def test_it_downloads_loads_and_makes_songs_one_after_another(start, tmp_path):
    engine = start(STAND_IN_MEMORY_GB="12")
    ready = engine.until("ready")[-1]
    assert ready["computer"] == {"kind": "nvidia", "name": "Stand-in GPU", "memory_gb": 12.0}
    assert ready["settings"]["offload"] is False and ready["warnings"] == []
    for number in (1, 2):
        song = tmp_path / f"song-{number}.flac"
        engine.send(type="make_song", request_id=f"r{number}", output_file=str(song), idea="rain")
        events = engine.until("song_lines", "failed")
        assert [event["event"] for event in events][-2:] == ["song_done", "song_lines"] and song.exists()
        assert {event["request_id"] for event in events} == {f"r{number}"}
        assert [line["text"] for line in events[-1]["lines"]] == ["On the open road", "With the windows down", "Sing it loud"]
    assert engine.close() == 0


def test_a_waiting_song_goes_before_the_last_ones_lyric_timing(start, tmp_path):
    """So the next song isn't held up by the extra pass that times the last one's lines."""
    engine = start(STAND_IN_MUSIC_SECONDS="1")
    engine.until("ready")
    for number in (1, 2):
        engine.send(type="make_song", request_id=f"r{number}", output_file=str(tmp_path / f"{number}.flac"), idea="rain")
    events = engine.until("song_lines")
    events += engine.until("song_lines")
    order = [(event["event"], event["request_id"]) for event in events if event["event"] in ("song_done", "song_lines")]
    assert order == [("song_done", "r1"), ("song_done", "r2"), ("song_lines", "r1"), ("song_lines", "r2")]
    assert engine.close() == 0


def test_a_take_made_in_the_background_has_no_timing_to_wait_behind(start, tmp_path):
    """The app's best take first: song_lines comes at once, with no lines, so a press after it never waits for a timing."""
    engine = start()
    engine.until("ready")
    engine.send(type="make_song", request_id="extra", output_file=str(tmp_path / "extra.flac"), idea="rain", time_lines=False)
    events = engine.until("song_lines")
    assert [event["event"] for event in events][-2:] == ["song_done", "song_lines"] and events[-1]["lines"] is None
    assert engine.close() == 0


def test_a_line_fix_try_has_no_timing_to_wait_behind(start, tmp_path):
    """The app's Fix this line: a try's redo sends song_lines at once, with no lines; the hearing times them."""
    engine = start()
    engine.until("ready")
    song = tmp_path / "song.flac"
    engine.send(type="make_song", request_id="r1", output_file=str(song), idea="rain")
    engine.until("song_lines")
    engine.send(type="redo_part", request_id="try1", output_file=str(tmp_path / "try1.flac"), source_file=str(song),
                caption="rain", lyrics="[Verse]\nRain on the window", language="en", bpm=120, key="", time_signature="",
                length_seconds=30, start=4.0, end=8.0, time_lines=False)
    events = engine.until("song_lines")
    assert [event["event"] for event in events][-2:] == ["song_done", "song_lines"] and events[-1]["lines"] is None
    assert engine.close() == 0


def test_a_hearing_asked_for_after_a_song_answers_once_the_song_is_timed(start, tmp_path):
    """The app sends hear once the take is filed; the engine answers in an idle moment, after the timing."""
    engine = start(STAND_IN_SKIP_LINE="2")
    song = tmp_path / "song.flac"
    lyrics = "[Verse]\nRain on the window\nWith the windows down\n\n[Chorus]\nStay\nOoh"
    engine.send(type="make_song", request_id="r1", output_file=str(song), idea="rain", lyrics=lyrics)
    engine.until("song_lines")
    engine.send(type="hear", request_id="h1", file=str(song), lyrics=lyrics, language="en")
    heard = engine.until("song_heard")[-1]
    assert [(line["text"], line["sung"], line["checkable"]) for line in heard["lines"]] == [
        ("Rain on the window", 1, True), ("With the windows down", 0, True), ("Stay", 1, True), ("Ooh", 1, False)]
    assert heard["lines"][-1]["passes"]
    assert heard["mostly_unheard"] is False and heard["little_singing"] is False
    assert engine.close() == 0


def test_a_take_with_no_singing_heard_says_so(start, tmp_path):
    """No word heard: no lines to mark, and little_singing, which the app's best take first makes again."""
    engine = start(STAND_IN_SKIP_LINE="all")
    song = tmp_path / "song.flac"
    lyrics = "[Verse]\nRain on the window\nOoh\n\n[Chorus]\nStay"
    engine.send(type="make_song", request_id="r1", output_file=str(song), idea="rain", lyrics=lyrics)
    engine.until("song_lines")
    engine.send(type="hear", request_id="h1", file=str(song), lyrics=lyrics, language="en")
    heard = engine.until("song_heard")[-1]
    assert heard["lines"] is None and heard["mostly_unheard"] is True and heard["little_singing"] is True
    assert [line["checkable"] for line in heard["unmarked_lines"]] == [True, False, True]
    assert engine.close() == 0


def test_prints_from_ace_step_never_reach_the_events(start, tmp_path):
    engine = start(STAND_IN_NOISY="1")
    engine.until("ready")  # every line parsed as JSON on the way
    engine.send(type="make_song", request_id="r1", output_file=str(tmp_path / "a.flac"))
    engine.until("song_done")
    assert engine.close() == 0


def test_a_bad_request_is_answered_and_the_engine_carries_on(start, tmp_path):
    engine = start()
    engine.until("ready")
    engine.send(type="make_song", request_id="r1", output_file=str(tmp_path / "a.mp3"))
    failed = engine.until("failed")[-1]
    assert (failed["error"], failed["request_id"]) == ("bad_request", "r1")  # so the app can end that song
    engine.send(type="make_song", request_id="r2", output_file=str(tmp_path / "a.flac"))
    assert engine.until("song_done")[-1]["request_id"] == "r2"
    engine.send(type="shutdown")
    assert engine.close() == 0


def test_a_cancel_arrives_while_a_song_is_being_made(start, tmp_path):
    engine = start(STAND_IN_MUSIC_SECONDS="1")
    engine.until("ready")
    engine.send(type="make_song", request_id="r1", output_file=str(tmp_path / "a.flac"), idea="x")
    engine.until("song_text")
    engine.send(type="cancel", request_id="r1")
    assert engine.until("cancelled", "song_done")[-1]["event"] == "cancelled"
    assert not (tmp_path / "a.flac").exists()
    assert engine.close() == 0


def test_a_computer_without_a_graphics_card_is_refused(start):
    engine = start(STAND_IN_DEVICE="none")
    assert engine.until("failed")[-1]["error"] == "unsupported_computer"
    assert engine.close() == 2


def test_a_card_whose_driver_pytorch_cant_use_is_told_apart(start, tmp_path):
    """Not "no NVIDIA card": the person has one, and updating its driver is what helps."""
    tools = tmp_path / "tools"
    tools.mkdir()
    (tools / "nvidia-smi").write_text("#!/bin/sh\necho 535.183.01\n")
    (tools / "nvidia-smi").chmod(0o755)
    engine = start(STAND_IN_DEVICE="none", PATH=f"{tools}{os.pathsep}{os.environ['PATH']}")
    failed = engine.until("failed")[-1]
    assert failed["error"] == "nvidia_driver_unusable" and "535.183.01" in failed["message"]
    assert engine.close() == 2


def test_a_failed_download_is_reported(start):
    engine = start(STAND_IN_FAIL_HUB="1", STAND_IN_FAIL_DOWNLOAD="1")  # neither way gets through
    assert engine.until("failed")[-1]["error"] == "models_download_failed"
    assert engine.close() == 3


def test_text_reads_right_whatever_the_systems_code_page(start, tmp_path):
    # Windows decodes pipes in its old code page (cp1252 in the US); the review saw text garbled and
    # the reading stop for good on a curly quote, 2026-11-02.
    engine = start(PYTHONIOENCODING="cp1252")
    engine.until("ready")
    lyrics = "[Verse]\n“Señor” — café, naïve\n夏の海の歌"
    song = tmp_path / "Señor 夏.flac"
    engine.send(type="make_song", request_id="r1", output_file=str(song), idea="x", lyrics=lyrics)
    events = engine.until("song_done", "failed")
    assert events[-1]["event"] == "song_done" and song.exists()
    assert next(event for event in events if event["event"] == "song_text")["lyrics"] == lyrics
    assert engine.close() == 0
