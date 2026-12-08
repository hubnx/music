import io
import json

import pytest

from music_engine.protocol import BadRequest, Cancel, Events, FixLine, Hear, MakeSong, RedoPart, Restyle, Shutdown, SongText, parse_request


def request(**fields) -> str:
    return json.dumps({"type": "make_song", "request_id": "r1", "output_file": "/songs/a.flac", **fields})


def test_a_minimal_request_leaves_the_rest_to_the_engine():
    assert parse_request(request()) == MakeSong(request_id="r1", output_file="/songs/a.flac")


def test_every_field_is_read():
    parsed = parse_request(request(idea="  a song about rain ", lyrics="[Verse]\nhi", length_seconds=120, seed=7))
    assert parsed == MakeSong("r1", "/songs/a.flac", idea="a song about rain", lyrics="[Verse]\nhi",
                              length_seconds=120.0, seed=7)


def test_the_computers_language_comes_along():
    assert parse_request(request()).fallback_language == "en"
    assert parse_request(request(fallback_language="DE")).fallback_language == "de"


def test_a_name_line_comes_along_trimmed_and_an_empty_one_is_none():
    assert parse_request(request(name_line=" Happy birthday, dear Maya ")).name_line == "Happy birthday, dear Maya"
    assert parse_request(request(name_line="  ")).name_line is None and parse_request(request()).name_line is None


def test_cancel_and_shutdown():
    assert parse_request('{"type": "cancel", "request_id": "r1"}') == Cancel("r1")
    assert parse_request('{"type": "shutdown"}') == Shutdown()


@pytest.mark.parametrize("line, says", [
    ("not json", "not JSON"),
    ("[1]", "JSON object"),
    ('{"type": "dance"}', "unknown type"),
    (request(output_file="/songs/a.mp3"), ".flac"),
    (request(request_id=""), "request_id"),
    (request(lyrics="la", instrumental=True), "lyrics and be instrumental"),
    (request(instrumental="yes"), "instrumental"),
    (request(length_seconds=10), "length_seconds"),
    (request(length_seconds=600), "length_seconds"),
    (request(length_seconds=True), "length_seconds"),
    (request(seed=-1), "seed"),
    (request(seed=2**31), "seed"),
    (request(seed=True), "seed"),
    (request(idea="x" * 2001), "idea"),
    (request(lyrics="x" * 5001), "lyrics"),
    (request(fallback_language="english"), "fallback_language"),
    (request(fallback_language=7), "fallback_language"),
    (request(name_line="x" * 161), "name_line"),
    (request(name_line=7), "name_line"),
    (request(name_line="Happy birthday,\ndear Maya"), "name_line"),
    (request(name_line="Hi Maya", lyrics="[Verse]\nmy words"), "a name line is for lyrics the engine writes"),
    (request(name_line="Hi Maya", instrumental=True), "a name line is for lyrics the engine writes"),
])
def test_bad_requests_say_what_is_wrong(line, says):
    with pytest.raises(BadRequest, match=says):
        parse_request(line)


def test_events_are_one_json_line_each():
    out = io.StringIO()
    Events(out).send("progress", request_id="r1", stage="music", fraction=0.5)
    Events(out).send("song_text", lyrics="Früh\nam Morgen")
    first, second = out.getvalue().splitlines()
    assert json.loads(first) == {"event": "progress", "request_id": "r1", "stage": "music", "fraction": 0.5}
    assert json.loads(second)["lyrics"] == "Früh\nam Morgen"


def redo(**fields) -> str:
    message = {"type": "redo_part", "request_id": "r2", "output_file": "/songs/take.flac", "source_file": "/songs/a.flac",
               "caption": "pop", "lyrics": "[Verse]\nRain", "language": "en", "bpm": 100, "key": "C major",
               "time_signature": "4", "length_seconds": 120, "start": 30, "end": 50, "seed": None}
    return json.dumps({**message, **fields})


def test_a_part_to_make_again_is_read_whole():
    assert parse_request(redo()) == RedoPart(
        request_id="r2", output_file="/songs/take.flac", source_file="/songs/a.flac", caption="pop", lyrics="[Verse]\nRain",
        language="en", bpm=100, key="C major", time_signature="4", length_seconds=120.0, start=30.0, end=50.0, seed=None)


@pytest.mark.parametrize("fields", [{"start": 50, "end": 30}, {"end": 130}, {"start": -1}, {"start": 30, "end": 30.1}, {"mode": "loud"},
                                    {"source_file": "/songs/a.mp3"}, {"lyrics": ""}, {"bpm": 900}, {"caption": 7}])
def test_a_part_outside_the_song_or_too_short_is_refused(fields):
    with pytest.raises(BadRequest):
        parse_request(redo(**fields))


def fix(**fields) -> str:
    message = {"type": "fix_line", "request_id": "f1", "output_file": "/songs/take.flac", "source_file": "/songs/a.flac", "lyrics": "[Verse]\nRain\nSnow",
               "language": "en", "bpm": 100, "line": 1, "lines": [{"text": "Rain", "start": 31, "end": 33}, {"text": "Snow", "start": 35, "end": 37}],
               "heard": [{"text": "Rain", "sung": 1}, {"text": "Snow", "sung": 0}]}
    return json.dumps({**message, **fields})


def test_fix_this_line_is_read_with_the_takes_hearing():
    request = parse_request(fix())
    assert isinstance(request, FixLine)
    assert (request.line, request.bpm, request.language) == (1, 100, "en")
    assert request.heard[1] == {"text": "Snow", "sung": 0}


@pytest.mark.parametrize("fields", [{"line": 2}, {"line": -1}, {"line": True}, {"heard": [{"text": "Rain"}]}, {"heard": "all"}, {"lines": None},
                                    {"source_file": "/songs/a.mp3"}, {"bpm": 900}, {"bpm": True}, {"lyrics": ""}])
def test_fix_this_line_refuses_a_line_its_hearing_lacks(fields):
    with pytest.raises(BadRequest):
        parse_request(fix(**fields))


def test_a_redo_keeps_the_beat_unless_asked_for_a_new_idea():
    assert parse_request(redo()).mode == "keep_beat"
    assert parse_request(redo(mode="new_idea")).mode == "new_idea"


def test_a_filed_take_can_be_heard():
    message = {"type": "hear", "request_id": "h1", "file": "/songs/On the open road.flac", "lyrics": "[Verse]\nRain", "language": "en"}
    assert parse_request(json.dumps(message)) == Hear(request_id="h1", file="/songs/On the open road.flac", lyrics="[Verse]\nRain", language="en")
    with pytest.raises(BadRequest):
        parse_request(json.dumps({**message, "file": "/songs/a.mp3"}))


def test_a_song_without_a_style_can_still_be_redone():
    """ACE-Step's text model can write an empty style (review, 2026-11-04)."""
    assert parse_request(redo(caption="")).caption == ""


TAKE_TEXT = {"caption": "lo-fi beat", "lyrics": "[Verse]\nrain", "language": "EN", "bpm": 80, "key": "C minor", "time_signature": "4"}


def test_another_take_carries_its_songs_text():
    parsed = parse_request(request(idea="rain", text=TAKE_TEXT, length_seconds=171))
    assert parsed.text == SongText(caption="lo-fi beat", lyrics="[Verse]\nrain", language="en", bpm=80, key="C minor", time_signature="4")
    assert parsed.lyrics is None


@pytest.mark.parametrize("fields, says", [
    ({"text": TAKE_TEXT, "lyrics": "[Verse]\nmine"}, "lyrics must be null"),
    ({"text": "lo-fi"}, "text must be an object"),
    ({"text": {**TAKE_TEXT, "bpm": 900}}, "bpm must be"),
    ({"text": {**TAKE_TEXT, "lyrics": ""}}, "lyrics must be non-empty"),
])
def test_a_takes_text_is_checked_as_a_redos_is(fields, says):
    with pytest.raises(BadRequest, match=says):
        parse_request(request(**fields))



RESTYLE = {"type": "restyle", "request_id": "r9", "output_file": "/songs/b.flac", "source_file": "/songs/a.flac",
           "caption": "acoustic folk, fingerpicked guitar", "lyrics": "[Verse]\nOn the road", "language": "en", "bpm": 120,
           "key": "C major", "time_signature": "4", "length_seconds": 150, "strength": "close", "seed": None}


def test_a_restyle_is_read_whole():
    assert parse_request(json.dumps(RESTYLE)) == Restyle(
        request_id="r9", output_file="/songs/b.flac", source_file="/songs/a.flac", caption="acoustic folk, fingerpicked guitar",
        lyrics="[Verse]\nOn the road", language="en", bpm=120, key="C major", time_signature="4", length_seconds=150.0,
        instrumental=False, strength="close", seed=None)


@pytest.mark.parametrize("fields, says", [
    ({"strength": "wild"}, "strength"),
    ({"caption": "  "}, "new style"),
    ({"length_seconds": 900}, "length_seconds"),
    ({"source_file": "/songs/a.mp3"}, ".flac"),
    ({"instrumental": "no"}, "instrumental"),
])
def test_a_restyle_without_a_style_or_strength_is_refused(fields, says):
    with pytest.raises(BadRequest, match=says):
        parse_request(json.dumps({**RESTYLE, **fields}))
