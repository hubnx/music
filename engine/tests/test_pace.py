"""The progress bar between ACE-Step's reports: moving by the clock, jumping only at a stage's end."""
import time

from music_engine.pace import NEVER_PAST, STAGES, Pace


def test_the_bar_moves_while_a_stage_says_nothing_and_never_past_it():
    reported: list[float] = []
    with Pace(10, {"music": 0.1, "decoding": 0.1}, reported.append) as pace:  # 1 s a stage for a 10 s song
        pace.enter("music")
        time.sleep(1.8)
        music = list(reported)
        pace.enter("decoding")
        pace.finish()
    assert music[0] == 0.0 and len(music) >= 3 and music == sorted(music)  # moving, on the clock
    assert max(music) <= STAGES["music"][1] * NEVER_PAST + 1e-9  # waiting near the end of the stage, not past it
    assert reported[-2:] == [STAGES["decoding"][0], STAGES["decoding"][1]]
    assert set(pace.took) == {"music", "decoding"} and pace.took["music"] >= 1.8


def test_a_stage_already_passed_is_not_entered_again():
    reported: list[float] = []
    with Pace(10, {}, reported.append) as pace:
        pace.enter("decoding")
        pace.enter("music")
    assert reported == [STAGES["decoding"][0]]


def test_nothing_reports_after_the_finish():
    reported: list[float] = []
    with Pace(10, {}, reported.append) as pace:
        pace.enter("music")
        pace.finish()
        pace.enter("decoding")
        time.sleep(0.7)  # past a tick
    assert reported == [STAGES["music"][0], STAGES["decoding"][1]]
