import dataclasses
import time
from pathlib import Path

import pytest
import soundfile

from music_engine import acestep_engine, mac_float16
from music_engine.acestep_engine import (DEFAULT_LENGTH_SECONDS, INSTRUMENTAL_LYRICS, SURPRISE_IDEAS, AceStepEngine,
                                         SongCancelled, SongFailed, load_engine, suggested_length)
from music_engine.computer import Computer
from music_engine.hearing import Heard, judged
from music_engine.lyrics_heard import lines_heard
from music_engine.protocol import Hear, MakeSong, RedoPart, SongText
from acestep.inference import SAMPLE_SONG
from mlx_whisper import transcript_of


@pytest.fixture
def engine(tmp_path, calls, nvidia, nvidia_settings):
    return AceStepEngine(tmp_path, nvidia, nvidia_settings)


@pytest.fixture
def song(tmp_path):
    def make(**fields) -> MakeSong:
        return MakeSong(request_id="r1", output_file=str(tmp_path / "song.flac"), **fields)
    return make


def run(engine, request, cancelled=lambda: False):
    """The song as the app gets it: song_done's fields, then its lines, which serve times later."""
    events = []
    done, time_lines = engine.make_song(request, lambda event, **fields: events.append((event, fields)), cancelled)
    return {**done, "lines": time_lines() if time_lines else None}, events


def loudness_at_end(audio) -> float:
    """Root mean square of the last quarter second of the stand-in's 22,050 Hz sample."""
    return float((audio[-22050 // 4:] ** 2).mean() ** 0.5)


def call(calls, name):
    return next(details for called, details in calls if called == name)


def test_an_idea_becomes_text_then_music_without_the_planner(engine, song, calls, tmp_path):
    done, events = run(engine, song(idea="a song about rain", seed=7))
    assert call(calls, "create_sample") == {"query": "a song about rain", "instrumental": False,
                                           "vocal_language": "en", "temperature": 0.7, "max_tokens": 1000}
    params = call(calls, "generate_music")["params"]
    assert params["thinking"] is False and not params["use_cot_metas"] and not params["use_cot_caption"]
    assert (params["caption"], params["bpm"], params["keyscale"], params["vocal_language"]) == (
        "bright pop: a song about rain", 120, "C Major", "en")
    assert params["lyrics"].startswith("[Verse]\nOn the open road")
    assert params["seed"] == 7 and call(calls, "generate_music")["seeds"] == [7]
    assert params["duration"] == 150  # the length the text suggested
    made, sample = (soundfile.read(path, always_2d=True)[0] for path in (tmp_path / "song.flac", SAMPLE_SONG))
    assert len(made) == len(sample) and loudness_at_end(made) < loudness_at_end(sample) / 4  # the sample, faded out
    assert not list(tmp_path.glob(".making-*"))
    assert done["seed"] == 7 and done["length_seconds"] == 150 and done["seconds"]["decoding"] == 0.5
    kinds = [event for event, _ in events]
    assert kinds[0] == "progress" and kinds[1] == "song_text" and kinds[-1] == "progress"
    # Paced (pace.py): the music from 0, decoding from 0.75, full but for filing at 0.98, never back.
    fractions = [fields["fraction"] for event, fields in events if fields.get("stage") == "music"]
    assert fractions[0] == 0.0 and 0.75 in fractions and fractions[-1] == 0.98 and fractions == sorted(fractions)


def test_an_empty_idea_is_a_surprise_picked_by_the_seed(engine, song, calls):
    run(engine, song(seed=3))
    assert call(calls, "create_sample")["query"] == SURPRISE_IDEAS[3 % len(SURPRISE_IDEAS)]


def test_the_users_lyrics_are_kept_as_written(engine, song, calls):
    _, events = run(engine, song(idea="sad piano", lyrics="[Verse]\nmy own words", length_seconds=120))
    assert call(calls, "format_sample") == {"caption": "sad piano", "lyrics": "[Verse]\nmy own words",
                                           "user_metadata": {"language": "en", "duration": 120.0}}
    assert call(calls, "generate_music")["params"]["lyrics"] == "[Verse]\nmy own words"
    assert dict(events)["song_text"]["lyrics"] == "[Verse]\nmy own words"
    assert call(calls, "generate_music")["params"]["duration"] == 120


def test_each_sung_line_is_timed_in_order(engine, song, calls):
    """For the lyrics that follow the singing: section names are lines of the lyrics, never sung."""
    done, _ = run(engine, song(idea="rain", lyrics="[Verse]\nRain on the window\nAll night long\n\n[Chorus]\nStay", length_seconds=120))
    assert [line["text"] for line in done["lines"]] == ["Rain on the window", "All night long", "Stay"]
    starts = [line["start"] for line in done["lines"]]
    assert starts == sorted(starts) and all(0 <= line["start"] < line["end"] <= 120 for line in done["lines"])


@pytest.mark.parametrize("times, kept", [
    ([(10, 13), (14, 17), (18, 22)], [10, 14, 18]),
    ([(0, 21), (21.5, 25), (26, 30), (31, 34), (35, 38)], [None, 21.5, 26, 31, 35]),  # an intro swallowed
    ([(10, 13), (0, 0), (14, 17), (18, 22)], [10, None, 14, 18]),  # a repeated line it couldn't place
    ([(10, 13), (13.1, 13.4), (14, 17), (18, 22)], [10, None, 14, 18]),  # squeezed under a second
])
def test_unbelievable_line_times_keep_their_words_but_no_time(times, kept):
    lines = [{"text": f"line {index}", "start": start, "end": end} for index, (start, end) in enumerate(times)]
    checked = acestep_engine.plausible_line_times(lines)
    assert [line["text"] for line in checked] == [line["text"] for line in lines]
    assert [line["start"] for line in checked] == kept


def test_a_line_far_longer_than_the_rest_starts_where_a_usual_one_would():
    """The first line swallowed the intro: 1.1-12.2 s, heard from 9.0 s (Whisper, 2026-11-04)."""
    lines = [{"text": "first", "start": 1.1, "end": 12.2}] + [
        {"text": f"line {index}", "start": 12.2 + index * 4, "end": 15.6 + index * 4} for index in range(5)]
    first = acestep_engine.plausible_line_times(lines)[0]
    assert first["end"] == 12.2 and 6.5 < first["start"] < 8


def test_a_long_line_mid_song_keeps_its_start():
    """92.96-103 s was a pair sung twice: heard from 92.9 s, its extra length at its end (review, 2026-11-04)."""
    lines = [{"text": f"line {index}", "start": 80 + index * 4, "end": 83.4 + index * 4} for index in range(3)]
    lines.append({"text": "sung twice", "start": 92.96, "end": 103.0})
    lines += [{"text": f"after {index}", "start": 103.5 + index * 4, "end": 106.9 + index * 4} for index in range(3)]
    assert acestep_engine.plausible_line_times(lines)[3]["start"] == 92.96


def test_a_song_with_few_believable_line_times_shows_none():
    lines = [{"text": f"line {index}", "start": 0, "end": 0} for index in range(4)] + [{"text": "x", "start": 10, "end": 13}]
    assert acestep_engine.plausible_line_times(lines) is None


def test_a_part_is_made_again_from_the_song_with_its_own_words(engine, calls, tmp_path):
    """ACE-Step's repaint, told the exact stretch as its own app does; nothing is written anew."""
    part = RedoPart(request_id="r2", output_file=str(tmp_path / "take.flac"), source_file=str(tmp_path / "song.flac"),
                    caption="pop", lyrics="[Verse]\nRain on the window\n\n[Chorus]\nStay", language="en", bpm=100,
                    key="C major", time_signature="4", length_seconds=120.0, start=30.0, end=50.0, seed=5)
    done, time_lines = engine.redo_part(part, lambda *args, **fields: None, lambda: False)
    params = call(calls, "generate_music")["params"]
    assert {name: params[name] for name in ("task_type", "src_audio", "repainting_start", "repainting_end", "chunk_mask_mode", "instruction")} \
        == {"task_type": "repaint", "src_audio": part.source_file, "repainting_start": 30.0, "repainting_end": 50.0,
            "chunk_mask_mode": "explicit", "instruction": "Repaint the mask area based on the given conditions:"}
    assert (params["lyrics"], params["bpm"], params["seed"], params["duration"]) == (part.lyrics, 100, 5, 120.0)
    assert not any(name in ("create_sample", "format_sample") for name, _ in calls)
    assert [line["text"] for line in time_lines()] == ["Rain on the window", "Stay"] and done["seconds"]["writing"] == 0.0
    # The rest held at every step, so the new stretch keeps the beat, and never re-leveled afterwards.
    assert (params["repaint_mode"], params["repaint_strength"], params["enable_normalization"]) == ("conservative", 0.0, False)


def test_a_redone_stretch_is_level_matched_to_its_take(engine, calls, tmp_path, monkeypatch):
    """Its loudness at the edges set to the take's (redo_level.py), before the take is filed."""
    from music_engine import acestep_engine
    matched = []
    monkeypatch.setattr(acestep_engine, "match_redo_level", lambda source, redone, start, end: matched.append((source, redone.exists(), start, end)))
    part = RedoPart(request_id="r4", output_file=str(tmp_path / "take.flac"), source_file=str(tmp_path / "song.flac"),
                    caption="pop", lyrics="[Chorus]\nStay", language="en", bpm=100, key="C major", time_signature="4",
                    length_seconds=120.0, start=30.0, end=50.0, seed=5)
    engine.redo_part(part, lambda *args, **fields: None, lambda: False)
    assert matched == [(Path(part.source_file), True, 30.0, 50.0)]


def test_a_failed_level_match_still_files_the_redo(engine, calls, tmp_path, monkeypatch):
    from music_engine import acestep_engine

    def broken(*args):
        raise ValueError("the source is at another rate")
    monkeypatch.setattr(acestep_engine, "match_redo_level", broken)
    part = RedoPart(request_id="r5", output_file=str(tmp_path / "take.flac"), source_file=str(tmp_path / "song.flac"),
                    caption="pop", lyrics="[Chorus]\nStay", language="en", bpm=100, key="C major", time_signature="4",
                    length_seconds=120.0, start=30.0, end=50.0, seed=5)
    done, _ = engine.redo_part(part, lambda *args, **fields: None, lambda: False)
    assert Path(done["output_file"]).exists()


def test_fix_this_line_hears_with_the_engines_recogniser(engine, tmp_path, monkeypatch):
    """The engine hands line_fix.py its own hearing, against the take's lyrics and language, and answers with what
    line_fix.py decided; no music is made."""
    from music_engine import line_fix
    from music_engine.protocol import FixLine
    seen = {}

    def fake_fix_line(source, output, *, hear, **rest):
        seen.update(source=source, index=rest["index"], bpm=rest["bpm"])
        return line_fix.Outcome(fixed=False, copy_line=None, fit=None)
    monkeypatch.setattr(line_fix, "fix_line", fake_fix_line)
    request = FixLine(request_id="f1", output_file=str(tmp_path / "fixed.flac"), source_file=str(tmp_path / "song.flac"),
                      lyrics="[Chorus]\nStay\nGo", language="en", bpm=None, line=1,
                      lines=[{"text": "Stay", "start": 31, "end": 33}, {"text": "Go", "start": 35, "end": 37}],
                      heard=[{"text": "Stay", "sung": 1}, {"text": "Go", "sung": 0}])
    outcome = engine.fix_line(request, lambda: False)
    assert seen == {"source": tmp_path / "song.flac", "index": 1, "bpm": 120.0}  # no tempo in the text: the fallback's
    assert not outcome.fixed


def test_a_redo_for_a_new_idea_holds_the_rest_only_at_first(engine, calls, tmp_path):
    part = RedoPart(request_id="r3", output_file=str(tmp_path / "take.flac"), source_file=str(tmp_path / "song.flac"),
                    caption="pop", lyrics="[Chorus]\nStay", language="en", bpm=100, key="C major", time_signature="4",
                    length_seconds=120.0, start=30.0, end=50.0, seed=5, mode="new_idea")
    engine.redo_part(part, lambda *args, **fields: None, lambda: False)
    params = call(calls, "generate_music")["params"]
    assert (params["repaint_mode"], params["repaint_strength"], params["enable_normalization"]) == ("balanced", 0.9, False)


def test_a_length_too_short_for_the_words_is_raised(engine, song, calls):
    """The words come first: 40 lines need 170 s, so a 1-minute choice
    becomes 2:50 and the song says what it was raised from."""
    lyrics = "[Verse]\n" + "\n".join(f"line {index}" for index in range(40))
    done, _ = engine.make_song(song(idea="rain", lyrics=lyrics, length_seconds=60), lambda *args, **fields: None, lambda: False)
    assert (done["length_seconds"], done["length_raised_from"], done["lines_beyond_length"]) == (170.0, 60.0, 0)
    assert call(calls, "generate_music")["params"]["duration"] == 170.0


def test_a_song_left_untimed_says_why_in_the_log(caplog):
    """Two of three lines squeezed under a second: too few believable, and the log counts why."""
    from music_engine.acestep_engine import plausible_line_times
    lines = [{"text": "a", "start": 10.0, "end": 13.0}, {"text": "b", "start": 13.1, "end": 13.4}, {"text": "c", "start": 13.5, "end": 13.7}]
    with caplog.at_level("INFO", logger="music_engine"):
        assert plausible_line_times(lines) is None
    assert "line_timing_implausible lines=3 believable=1 short=2 long=0 early=0" in caplog.text


def test_a_length_the_song_chose_itself_is_raised_without_saying_the_person_chose_it(engine, song, calls, monkeypatch):
    """Let the song decide: the text model suggests 60 s, the 40 lines need 170 s; made 170 s long, no note."""
    monkeypatch.setenv("STAND_IN_SUGGESTED_SECONDS", "60")
    monkeypatch.setenv("STAND_IN_LYRICS", "[Verse]\n" + "\n".join(f"line {index}" for index in range(40)))
    done, _ = engine.make_song(song(idea="rain"), lambda *args, **fields: None, lambda: False)
    assert (done["length_seconds"], done["length_raised_from"]) == (170.0, None)


def test_lyrics_the_longest_song_cannot_hold_say_how_many_lines_may_not_fit(engine, song, calls):
    lyrics = "\n".join(f"line {index}" for index in range(80))  # 340 s of singing; a song is at most 240 s
    done, _ = engine.make_song(song(idea="rain", lyrics=lyrics, length_seconds=60), lambda *args, **fields: None, lambda: False)
    assert (done["length_seconds"], done["length_raised_from"], done["lines_beyond_length"]) == (240.0, 60.0, 24)
    done, _ = engine.make_song(song(idea="rain", lyrics=lyrics, length_seconds=240), lambda *args, **fields: None, lambda: False)
    assert (done["length_raised_from"], done["lines_beyond_length"]) == (None, 24)


def test_a_length_the_words_fit_in_is_left_alone(engine, song, calls):
    done, _ = engine.make_song(song(idea="rain", lyrics="[Verse]\nRain on the window", length_seconds=60), lambda *args, **fields: None, lambda: False)
    assert (done["length_seconds"], done["length_raised_from"], done["lines_beyond_length"]) == (60.0, None, 0)
    done, _ = engine.make_song(song(idea="rain", instrumental=True, length_seconds=30), lambda *args, **fields: None, lambda: False)
    assert (done["length_seconds"], done["length_raised_from"]) == (30.0, None)


def test_a_filed_take_is_heard_and_its_lines_counted(engine, song, calls, tmp_path, monkeypatch):
    """The recognizer's words matched to the lyrics (lyrics_heard.py): a line the take skipped shows as never sung."""
    monkeypatch.setenv("STAND_IN_SKIP_LINE", "2")
    done, _ = engine.make_song(song(idea="rain", lyrics="[Verse]\nRain on the window\nWith the windows down\n\n[Chorus]\nStay"),
                               lambda *args, **fields: None, lambda: False)
    heard = engine.hear(Hear(request_id="h1", file=done["output_file"], lyrics="[Verse]\nRain on the window\nWith the windows down\n\n[Chorus]\nStay", language="en")).lines
    assert [(line["text"], line["sung"]) for line in heard] == [("Rain on the window", 1), ("With the windows down", 0), ("Stay", 1)]
    assert call(calls, "load_model")["model"] == "large-v3-turbo" and call(calls, "transcribe")["language"] == "en"


def test_the_recogniser_hears_with_torchs_own_defaults_whatever_ace_step_left(engine, song, calls):
    """ACE-Step's language model can leave torch's defaults at bfloat16 on the card; Whisper then failed every
    take on NVIDIA cards (hearing.py › plain_torch_defaults, the demo video's run, 2026-11-12)."""
    import torch

    torch.set_default_dtype(torch.bfloat16)
    torch.set_default_device("cuda")
    try:
        done, _ = engine.make_song(song(idea="rain", lyrics="[Verse]\nRain on the window"), lambda *args, **fields: None, lambda: False)
        assert engine.hear(Hear(request_id="h1", file=done["output_file"], lyrics="[Verse]\nRain on the window", language="en")).lines
        for step in ("load_model", "transcribe"):
            assert (call(calls, step)["dtype"], call(calls, step)["device"]) == (torch.float32, "cpu")
        assert (torch.get_default_dtype(), torch.get_default_device()) == (torch.bfloat16, "cuda")  # as ACE-Step left them
    finally:
        torch.set_default_dtype(torch.float32)
        torch.set_default_device("cpu")


def test_a_small_card_lets_the_recogniser_go_after_each_hearing(tmp_path, calls, nvidia_settings, song):
    """Kept on an 8 GB card beside the sound model, the recognizer left the second song no memory, and a 12 GB card
    80 MB (check_memory.py, 2026-11-17): under 16 GB it leaves after each hearing; a larger card keeps it, as reloading
    costs seconds."""
    from music_engine.computer import Computer

    for memory, kept in ((8.0, False), (12.0, False), (16.0, True), (24.0, True)):
        engine = AceStepEngine(tmp_path, Computer("nvidia", "Stand-in GPU", memory), nvidia_settings)
        done, _ = engine.make_song(song(idea="rain", lyrics="[Verse]\nRain on the window"), lambda *args, **fields: None, lambda: False)
        assert engine.hear(Hear(request_id="h1", file=done["output_file"], lyrics="[Verse]\nRain on the window", language="en")).lines
        assert (engine.hearer.model is not None) is kept


def test_the_recogniser_s_code_loads_at_start_without_its_weights(tmp_path, calls):
    """Loaded before the request reader blocks on input, as a native library first loaded during that read can wait
    forever on Windows (__main__.py, 2026-11-18); the weights stay for the first hearing."""
    import sys

    from music_engine.hearing import Hearer

    sys.modules.pop("whisper", None)
    hearer = Hearer(tmp_path, "nvidia", keep_loaded=False)
    hearer.preload()
    assert "whisper" in sys.modules and hearer.model is None and not [call for call in calls if call["step"] == "load_model"]


def test_a_take_that_cannot_be_heard_stays_unmarked(engine, song, monkeypatch):
    monkeypatch.setenv("STAND_IN_FAIL_HEARING", "1")
    done, _ = engine.make_song(song(idea="rain", lyrics="[Verse]\nRain"), lambda *args, **fields: None, lambda: False)
    assert engine.hear(Hear(request_id="h1", file=done["output_file"], lyrics="[Verse]\nRain", language="en")) == Heard(None)


def hearing_of(lyrics: str, sung: str) -> Heard:
    transcript = transcript_of(sung)
    return judged(lines_heard(lyrics, transcript), transcript, lyrics, "en")


def test_unheard_vocables_leave_a_heard_phrase_marked():
    heard = hearing_of("Ooh\nRain on the window\nLa la\nMmm", "Rain on the window")
    assert not heard.mostly_unheard and not heard.little_singing
    assert [(line["sung"], line["checkable"]) for line in heard.lines] == [(0, False), (1, True), (0, False), (0, False)]
    assert heard.lines[1]["passes"]


def test_missing_exactly_half_the_lines_with_words_still_marks_them():
    heard = hearing_of("Rain on the window\nOoh\nAll night long", "Rain on the window")
    assert not heard.mostly_unheard
    assert [line["sung"] for line in heard.lines] == [1, 0, 0]


def test_sung_vocables_cannot_rescue_two_missed_lines_out_of_three(caplog):
    with caplog.at_level("INFO", logger="music_engine"):
        heard = hearing_of("Rain on the window\nOoh\nAll night long\nMmm\nStay", "Rain on the window\nOoh\nMmm")
    assert heard.lines is None and heard.mostly_unheard and not heard.little_singing
    assert [line["checkable"] for line in heard.unmarked] == [True, False, True, False, True]
    assert heard.unmarked[1]["passes"] and heard.unmarked[3]["passes"]
    assert "hearing_lines sung=1,1,0,1,0" in caplog.text
    assert "hearing_unreliable unheard=2 of 3 " in caplog.text


def test_no_checkable_lines_leave_the_word_test_independent():
    heard = hearing_of("Ooh\nLa la", "")
    assert not heard.mostly_unheard and heard.little_singing
    assert [line["checkable"] for line in heard.lines] == [False, False]
    assert hearing_of("", "") == Heard([])


def test_a_hearing_that_misses_most_lines_marks_nothing(engine, song, monkeypatch):
    """Two of three lines unheard is a hearing that failed (another language, the singing buried), not skips; said
    as such. Its words were heard, though, so it isn't a take with little singing, which the best take first would
    make again (check_singing_heard.py: that trigger fired on 7% of good takes). The lines as heard come too, unmarked,
    so the app lights the one it heard (2026-11-18: such takes lit nothing where the timing was missing)."""
    lyrics = "[Verse]\nRain on the window tonight\nWith the windows down again\n\n[Chorus]\nStay with me until the morning"
    done, _ = engine.make_song(song(idea="rain", lyrics=lyrics), lambda *args, **fields: None, lambda: False)
    from acestep import _stand_in
    _stand_in.LYRICS_MADE[:] = ["[Verse]\nSomething else entirely\nNothing alike at all\n\n[Chorus]\nStay with me until the morning"]
    heard = engine.hear(Hear(request_id="h1", file=done["output_file"], lyrics=lyrics, language="en"))
    assert (heard.lines, heard.mostly_unheard, heard.little_singing) == (None, True, False)
    assert [line["sung"] for line in heard.unmarked] == [0, 0, 1] and heard.unmarked[2]["passes"]


def test_a_take_heard_full_of_made_up_words_counts_as_no_singing(engine, song):
    """Only the lyrics' words heard count as singing (hearing.py › MATCHED_AT_LEAST): on takes with no singing Whisper
    wrote enough words of its own to pass a raw count on 45 of 80 hearings (measured 2026-11-18).
    Here seven made-up words against nine written would have passed it; none is the lyrics', so the take has none."""
    lyrics = "[Verse]\nRain on the window\nWith the windows down\n\n[Chorus]\nStay"
    done, _ = engine.make_song(song(idea="rain", lyrics=lyrics), lambda *args, **fields: None, lambda: False)
    from acestep import _stand_in
    _stand_in.LYRICS_MADE[:] = ["[Verse]\nSubscribe now\nThanks so much everybody\n\n[Chorus]\nBye"]
    heard = engine.hear(Hear(request_id="h1", file=done["output_file"], lyrics=lyrics, language="en"))
    assert heard.little_singing and heard.mostly_unheard


def test_the_song_comes_before_its_lyric_timing(engine, song, calls):
    """The timing is another pass of the sound model, about 20 s of a song's 73 on an M3 Pro: run once
    no song waits (serve), never between the song and the person (the laptop test, 2026-11-04)."""
    done, time_lines = engine.make_song(song(idea="rain", lyrics="[Verse]\nRain on the window"), lambda *args, **fields: None,
                                        lambda: False)
    assert "lines" not in done and not any(called == "get_lyric_timestamp" for called, _ in calls)
    assert [line["text"] for line in time_lines()] == ["Rain on the window"]


def test_another_take_keeps_its_songs_text(engine, song, calls):
    """Same words, style, tempo and key, no text model (the laptop test: written again, 80 BPM in C
    minor came back as 70 in D minor)."""
    text = SongText(caption="lo-fi beat", lyrics="[Verse]\nRain on the window", language="en", bpm=80, key="C minor",
                    time_signature="4")
    done, events = run(engine, song(idea="rain", text=text, length_seconds=171.0))
    assert not any(called in ("create_sample", "format_sample") for called, _ in calls)
    params = call(calls, "generate_music")["params"]
    assert (params["caption"], params["lyrics"], params["bpm"], params["keyscale"], params["duration"]) == (
        "lo-fi beat", "[Verse]\nRain on the window", 80, "C minor", 171.0)
    assert events[0] == ("song_text", {**dataclasses.asdict(text), "length_seconds": 171.0})  # no writing stage
    assert done["length_seconds"] == 171.0 and done["seconds"]["writing"] < 1


def test_a_failed_timing_still_gives_the_song(engine, song, calls, monkeypatch):
    monkeypatch.setenv("STAND_IN_FAIL_TIMING", "1")
    done, _ = run(engine, song(idea="rain", lyrics="[Verse]\nRain on the window"))
    assert done["lines"] is None and done["output_file"]


def test_an_instrumental_has_no_lyrics(engine, song, calls):
    done, _ = run(engine, song(idea="ambient", instrumental=True))
    assert done["lines"] is None and not any(called == "get_lyric_timestamp" for called, _ in calls)
    assert call(calls, "create_sample")["instrumental"] is True
    params = call(calls, "generate_music")["params"]
    assert params["instrumental"] is True and params["lyrics"] == INSTRUMENTAL_LYRICS


@pytest.mark.parametrize("suggested, length", [(None, DEFAULT_LENGTH_SECONDS), (0, DEFAULT_LENGTH_SECONDS),
                                               (30, 60), (150, 150), (600, 240)])
def test_suggested_lengths_stay_in_range(suggested, length):
    assert suggested_length(suggested) == length


def test_a_cancel_after_the_text_stops_before_the_music(engine, song, calls, tmp_path):
    with pytest.raises(SongCancelled):
        run(engine, song(idea="x"), cancelled=lambda: True)
    assert "generate_music" not in [name for name, _ in calls]
    assert not (tmp_path / "song.flac").exists()


def test_a_cancel_during_the_music_drops_the_finished_file(engine, song, calls, tmp_path):
    answers = iter([False])  # not yet after the text; yes from then on, however often it's asked
    with pytest.raises(SongCancelled):
        run(engine, song(idea="x"), cancelled=lambda: next(answers, True))
    assert not (tmp_path / "song.flac").exists()


def test_a_cancel_during_the_music_stops_before_decoding_it(engine, song, monkeypatch, tmp_path):
    """The person's press waits a stretch, not a take: a cancel during the music stops at ACE-Step's next mark."""
    monkeypatch.setenv("STAND_IN_MUSIC_SECONDS", "2")  # 1 s of music, 0.8 s decoding, 0.2 s saving
    started = time.monotonic()
    with pytest.raises(SongCancelled):
        run(engine, song(idea="x"), cancelled=lambda: time.monotonic() - started > 0.3)  # pressed during the music
    assert time.monotonic() - started < 1.6  # stopped at decoding's mark, not after the whole 2 s
    assert not (tmp_path / "song.flac").exists() and not list(tmp_path.glob(".making-*"))


def test_failures_name_their_stage(engine, song, monkeypatch, tmp_path):
    monkeypatch.setenv("STAND_IN_FAIL_TEXT", "1")
    with pytest.raises(SongFailed) as failure:
        run(engine, song(idea="x"))
    assert failure.value.code == "text_failed"
    monkeypatch.delenv("STAND_IN_FAIL_TEXT")
    monkeypatch.setenv("STAND_IN_FAIL_MUSIC", "1")
    with pytest.raises(SongFailed) as failure:
        run(engine, song(idea="x"))
    assert failure.value.code == "music_failed"
    assert not (tmp_path / "song.flac").exists() and not list(tmp_path.glob(".making-*"))


def test_when_compiling_fails_it_loads_again_without(tmp_path, calls, nvidia, nvidia_settings, monkeypatch):
    monkeypatch.setenv("STAND_IN_FAIL_COMPILE", "1")
    engine = load_engine(tmp_path, nvidia, dataclasses.replace(nvidia_settings, compile=True, int8=True))
    loads = [details for name, details in calls if name == "initialize_service"]
    assert [load["compile_model"] for load in loads] == [True, False]
    assert loads[-1]["quantization"] is None
    assert engine.warnings == ["plain_settings_after_load_failure"]


def test_settings_reach_ace_step(engine, calls, nvidia_settings):
    load = call(calls, "initialize_service")
    assert (load["offload_to_cpu"], load["offload_dit_to_cpu"], load["quantization"]) == (False, False, None)
    assert call(calls, "text_initialize")["lm_model_path"] == "acestep-5Hz-lm-0.6B"


def test_a_mac_turns_on_float16_and_says_when_it_cant(tmp_path, calls, nvidia_settings, monkeypatch):
    monkeypatch.delenv(mac_float16.DECODER_SWITCH, raising=False)
    turned = []
    monkeypatch.setattr(mac_float16, "sound_model_in_float16", lambda sound: turned.append(sound))
    monkeypatch.setattr(mac_float16, "decoder_is_float16", lambda sound: False)
    apple = dataclasses.replace(nvidia_settings, mac_float16=True)
    engine = AceStepEngine(tmp_path, Computer("apple", "Apple M3 Pro", 36.0), apple)
    assert acestep_engine.os.environ[mac_float16.DECODER_SWITCH] == "1"
    assert turned == [engine.sound] and engine.warnings == ["mac_decoder_float32"]
    monkeypatch.delenv(mac_float16.DECODER_SWITCH)


def test_the_singing_language_is_locked(engine, song, calls):
    run(engine, song(idea="a love song in Spanish"))
    assert call(calls, "create_sample")["vocal_language"] == "es"
    calls.clear()
    run(engine, song(seed=1, fallback_language="de"))  # a surprise sings in the computer's language
    assert call(calls, "create_sample")["vocal_language"] == "de"


def test_the_engines_writing_is_capped_at_the_measured_length(engine, song, calls):
    """A writing with no song length ran to ACE-Step's limit (about 3,500 tokens), 3 minutes on a card; the engine's own
    writing is capped (writing_guard.py, 2026-11-18)."""
    from music_engine.writing_guard import WRITING_TOKENS_AT_MOST
    run(engine, song(idea="x"))
    assert [fields["max_tokens"] for name, fields in calls if name == "create_sample"] == [WRITING_TOKENS_AT_MOST]


def test_lyrics_that_loop_are_written_again(engine, song, calls, monkeypatch):
    import acestep.inference
    monkeypatch.setattr(acestep.inference, "_written", 0)
    monkeypatch.setenv("STAND_IN_BAD_FIRST_LYRICS", "1")
    _, events = run(engine, song(idea="x"))
    assert [name for name, _ in calls].count("create_sample") == 2
    assert dict(events)["song_text"]["lyrics"].startswith("[Verse]\nOn the open road")


def test_lyrics_holding_a_blocked_word_are_written_again(engine, song, calls, monkeypatch):
    import acestep.inference
    monkeypatch.setattr(acestep.inference, "_written", 0)
    monkeypatch.setenv("STAND_IN_BLOCKED_LYRICS", "first")
    _, events = run(engine, song(idea="x"))
    assert [name for name, _ in calls].count("create_sample") == 2
    assert dict(events)["song_text"]["lyrics"] == "[Verse]\nOn the open road\nWith the windows down\n[Chorus]\nSing it loud"


def test_an_occasions_line_is_sung_in_the_chorus_and_the_idea_goes_to_the_text_model_alone(engine, song, calls):
    """An occasion's name box (docs/features/making-songs.md): the text model drops names, so the engine sings
    the person's line itself, once written; never through the filter, as a name may be any word."""
    _, events = run(engine, song(idea="a happy birthday song", name_line="Happy birthday, dear Maya"))
    assert [fields["query"] for name, fields in calls if name == "create_sample"] == ["a happy birthday song"]
    assert dict(events)["song_text"]["lyrics"] == "[Verse]\nOn the open road\nWith the windows down\n[Chorus]\nHappy birthday, dear Maya\nSing it loud"


def test_a_blocked_line_written_twice_is_never_sung(engine, song, calls, monkeypatch):
    """The second try holds one too: that line is taken out before singing; "damn" alone would have stayed."""
    monkeypatch.setenv("STAND_IN_BLOCKED_LYRICS", "always")
    _, events = run(engine, song(idea="x"))
    sung = call(calls, "generate_music")["params"]["lyrics"]
    assert sung == dict(events)["song_text"]["lyrics"] == "[Verse]\nOn the open road\n[Chorus]\nSing it loud"


def test_the_users_own_lyrics_never_pass_through_the_filter(engine, song, calls):
    lyrics = "[Verse]\nDamn this fucking road\nOn the open road"
    _, events = run(engine, song(lyrics=lyrics))
    assert call(calls, "generate_music")["params"]["lyrics"] == lyrics == dict(events)["song_text"]["lyrics"]


def test_tempos_at_half_speed_are_doubled(engine, song, calls, monkeypatch):
    monkeypatch.setenv("STAND_IN_BPM", "50")
    _, events = run(engine, song(idea="upbeat pop"))
    assert call(calls, "generate_music")["params"]["bpm"] == 100 and dict(events)["song_text"]["bpm"] == 100


def test_models_come_at_the_tested_revisions(tmp_path, calls):
    from music_engine.models import PINNED, download_missing_models
    assert download_missing_models(tmp_path, "acestep-5Hz-lm-0.6B", lambda *args, **fields: None) == []
    assert {(details["repo_id"], details["revision"]) for name, details in calls if name == "snapshot_download"} \
        == {(repo, revision) for repo, revision in PINNED.items() if repo.startswith("ACE-Music/")}  # the recognizer's is a Mac's
    assert download_missing_models(tmp_path, "acestep-5Hz-lm-0.6B", lambda *args, **fields: None) == []  # present


def test_a_mac_gets_the_recogniser_with_the_models(tmp_path, calls):
    """The recognizer's weights (hearing.py) come at setup, pinned, once; an NVIDIA card has no entry yet."""
    from music_engine.models import PINNED, RECOGNISER_REPOS, download_missing_models
    assert download_missing_models(tmp_path, "acestep-5Hz-lm-0.6B", lambda *args, **fields: None, "apple") == []
    repo, folder = RECOGNISER_REPOS["apple"]
    fetched = [details for name, details in calls if name == "snapshot_download" and details["repo_id"] == repo]
    assert fetched == [{"repo_id": repo, "revision": PINNED[repo], "ignore_patterns": None}] and (tmp_path / folder / "weights.safetensors").exists()
    calls.clear()
    download_missing_models(tmp_path, "acestep-5Hz-lm-0.6B", lambda *args, **fields: None, "apple")
    assert not any(name == "snapshot_download" for name, _ in calls)  # present: nothing to fetch


def test_an_nvidia_card_gets_the_recogniser_from_openais_servers(tmp_path, calls, monkeypatch):
    from music_engine import models
    from music_engine.models import OPENAI_RECOGNISER_FILE, OPENAI_RECOGNISER_URL, download_missing_models
    monkeypatch.setattr(models, "_bytes_at", lambda url: 1_600_000_000)
    assert download_missing_models(tmp_path, "acestep-5Hz-lm-0.6B", lambda *args, **fields: None, "nvidia") == []
    assert [details["url"] for name, details in calls if name == "download_recogniser"] == [OPENAI_RECOGNISER_URL] and (tmp_path / OPENAI_RECOGNISER_FILE).exists()
    calls.clear()
    download_missing_models(tmp_path, "acestep-5Hz-lm-0.6B", lambda *args, **fields: None, "nvidia")
    assert not any(name == "download_recogniser" for name, _ in calls)


def test_a_recogniser_that_cannot_be_fetched_fails_setup_plainly(tmp_path, calls, monkeypatch):
    import pytest
    from music_engine import models
    from music_engine.models import ModelDownloadFailed, download_missing_models
    monkeypatch.setenv("STAND_IN_FAIL_HUB", "1")
    monkeypatch.setattr(models, "_bytes_at", lambda url: 0)
    with pytest.raises(ModelDownloadFailed):
        download_missing_models(tmp_path, "acestep-5Hz-lm-0.6B", lambda *args, **fields: None, "apple")


def test_the_unused_big_text_model_is_left_out(tmp_path, calls):
    """3.8 GB the engine never uses, and without it ACE-Step's check must still find the main model,
    or the engine would download all of it again when it loads."""
    from acestep.model_downloader import check_main_model_exists
    from huggingface_hub import FILE_SIZE
    from music_engine.models import BIG_TEXT_MODEL, _bytes_to_download, download_missing_models
    download_missing_models(tmp_path, "acestep-5Hz-lm-0.6B", lambda *args, **fields: None)
    assert not (tmp_path / BIG_TEXT_MODEL).exists() and check_main_model_exists(tmp_path)
    main = next(details for name, details in calls if name == "snapshot_download" and details["repo_id"] == "ACE-Music/Ace-Step1.5")
    assert main["ignore_patterns"] == [f"{BIG_TEXT_MODEL}/*"]
    # Progress counts only what comes: three parts and the configuration, not the fourth part.
    assert _bytes_to_download([("ACE-Music/Ace-Step1.5", main["ignore_patterns"])]) == 4 * FILE_SIZE


def test_the_big_text_model_comes_when_it_is_the_one_asked_for(tmp_path, calls):
    """check_on_modal.py --text-model acestep-5Hz-lm-1.7B compares the two text models."""
    from music_engine.models import BIG_TEXT_MODEL, download_missing_models
    download_missing_models(tmp_path, BIG_TEXT_MODEL, lambda *args, **fields: None)
    assert (tmp_path / BIG_TEXT_MODEL / "model.safetensors").exists()


def test_download_progress_counts_only_this_download(tmp_path):
    """An earlier setup's 1.7B files, or ACE-Step's own fallback's, would push progress past its total."""
    from music_engine.models import BIG_TEXT_MODEL, _bytes_in
    for part in (BIG_TEXT_MODEL, "vae"):
        (tmp_path / part).mkdir()
        (tmp_path / part / "model.safetensors").write_bytes(b"x" * 100)
    assert _bytes_in(tmp_path, [BIG_TEXT_MODEL]) == 100 and _bytes_in(tmp_path, []) == 200


def test_without_hugging_face_the_models_come_unpinned_and_say_so(tmp_path, calls, monkeypatch):
    from music_engine.models import download_missing_models
    monkeypatch.setenv("STAND_IN_FAIL_HUB", "1")
    assert download_missing_models(tmp_path, "acestep-5Hz-lm-0.6B", lambda *args, **fields: None) == ["models_unpinned"]
    assert [details["model"] for name, details in calls if name == "download"] == ["main", "acestep-5Hz-lm-0.6B"]


def test_hugging_face_is_never_asked_for_ace_steps_old_name(tmp_path, calls, monkeypatch):
    """Hugging Face renamed ACE-Step's organization, and anyone may claim the old name: ACE-Step's own downloader
    would then take their newest model and run its code (models.py › ACE_STEP_ORGANISATION). Pinned or not."""
    from music_engine.models import download_missing_models
    download_missing_models(tmp_path / "pinned", "acestep-5Hz-lm-0.6B", lambda *args, **fields: None)
    monkeypatch.setenv("STAND_IN_FAIL_HUB", "1")
    download_missing_models(tmp_path / "unpinned", "acestep-5Hz-lm-0.6B", lambda *args, **fields: None)
    pinned = [details["repo_id"] for name, details in calls if name == "snapshot_download"]
    unpinned = [details["repo_id"] for name, details in calls if name == "hugging_face_download"]
    assert pinned == ["ACE-Music/Ace-Step1.5", "ACE-Music/acestep-5Hz-lm-0.6B"] * 2  # the second time it fails
    assert unpinned == ["ACE-Music/Ace-Step1.5", "ACE-Music/acestep-5Hz-lm-0.6B"]


def test_lyrics_that_come_back_empty_twice_fail_plainly(engine, song, calls, monkeypatch):
    monkeypatch.setenv("STAND_IN_EMPTY_LYRICS", "1")
    with pytest.raises(SongFailed) as failure:
        run(engine, song(idea="x"))
    assert failure.value.code == "text_failed"
    assert "generate_music" not in [name for name, _ in calls]


@pytest.mark.parametrize("strength", ["close", "balanced", "free"])
def test_a_restyle_makes_the_song_again_in_the_new_style_at_its_strength(engine, tmp_path, calls, strength):
    """docs/features/takes-and-editing.md › Decided: the words, tempo, key and length kept, the style the person's."""
    from music_engine.acestep_engine import RESTYLE_SETTINGS
    from music_engine.protocol import Restyle

    source = tmp_path / "song.flac"
    source.write_bytes(b"fLaC")
    request = Restyle(request_id="r2", output_file=str(tmp_path / "take.flac"), source_file=str(source),
                      caption="acoustic folk, fingerpicked guitar", lyrics="[Verse]\nOn the road\n[Chorus]\nSing it loud",
                      language="en", bpm=120, key="C major", time_signature="4", length_seconds=150.0, strength=strength)
    done, time_lines = engine.restyle(request, lambda event, **fields: None, lambda: False)
    params = call(calls, "generate_music")["params"]
    assert {key: params[key] for key in ("task_type", "src_audio", "caption", "lyrics", "bpm", "keyscale", "duration")} == {
        "task_type": "cover", "src_audio": str(source), "caption": "acoustic folk, fingerpicked guitar",
        "lyrics": "[Verse]\nOn the road\n[Chorus]\nSing it loud", "bpm": 120, "keyscale": "C major", "duration": 150.0}
    assert {key: params[key] for key in ("audio_cover_strength", "cover_noise_strength")} == RESTYLE_SETTINGS[strength]
    assert done["length_seconds"] == 150.0 and (tmp_path / "take.flac").exists() and time_lines is not None


def test_an_instrumental_restyle_has_no_lines_to_time(engine, tmp_path, calls):
    from music_engine.protocol import Restyle

    request = Restyle(request_id="r3", output_file=str(tmp_path / "take.flac"), source_file=str(tmp_path / "song.flac"),
                      caption="orchestral, strings", lyrics="[Instrumental]", language="en", bpm=90, key="", time_signature="",
                      length_seconds=60.0, instrumental=True)
    _, time_lines = engine.restyle(request, lambda event, **fields: None, lambda: False)
    assert time_lines is None and call(calls, "generate_music")["params"]["instrumental"] is True


def test_when_every_writing_is_refused_the_least_bad_is_sung(engine, song, calls, monkeypatch):
    """Four writings (acestep_engine.WRITING_ATTEMPTS), all repeating themselves: the most varied is sung, not the last."""
    import acestep.inference

    written = iter(["[Verse]\nla\nla\nla\nla\nla\nla", "[Verse]\nsun\nsun\nsun\nsun\nsea\nsky",
                    "[Verse]\nhey\nhey\nhey\nhey\nhey\nhey", "[Verse]\nno\nno\nno\nno\nno\nyes"])
    real = acestep.inference.create_sample

    def repeating(*arguments, **options):
        return dataclasses.replace(real(*arguments, **options), lyrics=next(written))

    monkeypatch.setattr(acestep.inference, "create_sample", repeating)
    _, events = run(engine, song(idea="x"))
    assert [name for name, _ in calls].count("create_sample") == 4
    assert dict(events)["song_text"]["lyrics"] == "[Verse]\nsun\nsun\nsun\nsun\nsea\nsky"
