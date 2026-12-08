"""Fix this line in the engine (music_engine/line_fix.py), on a synthetic song: a beat, chords that repeat every 8 s, and
sung lines whose words repeat every four lines, so a skipped line has sung copies over the same chords. A stand-in
hearing calls a line sung where the voice band carries it, so each test is about what the candidate puts in the gap.
Each test names the rule it guards (the feature's gate 2)."""
from pathlib import Path

import numpy as np
import pytest
import soundfile

from music_engine.line_fix import FixCancelled, fix_line

RATE = 48_000
BPM = 120
LENGTH = 72.0
WORDS = ["Open road ahead", "Windows rolling down", "Radio turned up", "Singing all the way"]
LINES = [{"text": WORDS[index % 4], "start": 4.0 * index + 4.0, "end": 4.0 * index + 6.0} for index in range(16)]
SKIPPED = 5  # "Windows rolling down": sung at lines 1, 9 and 13, 16 and 32 s apart (a whole number of 8-s chord cycles)
PITCHES = [330.0, 392.0, 440.0, 494.0]  # each line of words its own tune, as a chorus sings the same tune each time


def backing() -> np.ndarray:
    seconds = np.arange(int(LENGTH * RATE)) / RATE
    roots = np.array([110.0, 146.8, 130.8, 164.8])  # a chord a bar (2 s at 120 bpm), the cycle every 8 s
    chord = roots[(seconds // 2.0).astype(int) % 4]
    # The chords under the voice, louder than it as in a real mix: the copies' chords check reads the whole mix.
    pad = 0.25 * (np.sin(2 * np.pi * chord * seconds) + 0.5 * np.sin(2 * np.pi * 1.5 * chord * seconds))
    kick = np.zeros_like(seconds)
    hit = np.arange(int(0.08 * RATE)) / RATE
    for beat in np.arange(0.0, LENGTH, 60 / BPM):
        start = int(beat * RATE)
        kick[start:start + len(hit)] += 0.5 * np.sin(2 * np.pi * 60 * hit) * np.exp(-hit * 40)
    return pad + kick


def voice(line: int) -> np.ndarray:
    seconds = np.arange(int(2.0 * RATE)) / RATE
    tone = PITCHES[line % 4] * (1 + 0.004 * np.sin(2 * np.pi * 5 * seconds))
    envelope = np.minimum(1, np.minimum(seconds, 2.0 - seconds) / 0.05)
    return 0.1 * envelope * (np.sin(2 * np.pi * np.cumsum(tone) / RATE) + 0.3 * np.sin(4 * np.pi * np.cumsum(tone) / RATE))


def ornament(line: int) -> np.ndarray:
    """A quiet note of its own under each line, different every time: real repeats of a chorus differ in their arrangement
    (the take's own repeats agreed from 0.942 in Run 4), so no two copies are the same sound, as no two are in a song."""
    seconds = np.arange(int(2.0 * RATE)) / RATE
    pitch = 110.0 * 2 ** (np.random.default_rng(100 + line).integers(0, 12) / 12)  # under the voice band the stand-in hears
    return 0.12 * np.sin(2 * np.pi * pitch * seconds)


def song(skipped: set[int]) -> np.ndarray:
    mix = backing()
    for index, line in enumerate(LINES):
        start = int(line["start"] * RATE)
        mix[start:start + int(2.0 * RATE)] += ornament(index)
        if index not in skipped:
            mix[start:start + int(2.0 * RATE)] += voice(index)
    mix += 0.003 * np.random.default_rng(7).standard_normal(len(mix))
    return np.stack([mix, mix], axis=1).astype(np.float32)


def write(path: Path, audio: np.ndarray) -> Path:
    soundfile.write(str(path), audio, RATE, format="FLAC", subtype="PCM_16")
    return path


def hear(file: Path) -> list[dict]:
    """The stand-in recognizer: a line is sung where its voice band (300–1000 Hz) carries a share of the sound there."""
    audio, rate = soundfile.read(str(file), dtype="float32", always_2d=True)
    mono = audio.mean(axis=1)
    heard = []
    for line in LINES:
        piece = mono[int((line["start"] + 0.3) * rate):int((line["end"] - 0.3) * rate)]
        spectrum = np.abs(np.fft.rfft(piece)) ** 2
        frequencies = np.fft.rfftfreq(len(piece), 1 / rate)
        share = spectrum[(frequencies >= 300) & (frequencies < 1000)].sum() / spectrum.sum()
        heard.append({"text": line["text"], "sung": int(share > 0.05)})
    return heard


def run(tmp_path: Path, take: np.ndarray, cancelled=lambda: False, hearing=None):
    source = write(tmp_path / "take.flac", take)
    output = tmp_path / "fixed.flac"
    outcome = fix_line(source, output, bpm=BPM, index=SKIPPED, lines=LINES, heard=hear(source), hear=hearing or hear, cancelled=cancelled,
                       scratch=tmp_path / "scratch")
    return outcome, output


def test_the_takes_own_sung_copy_fixes_the_line(tmp_path):
    take = song({SKIPPED})
    assert hear(write(tmp_path / "check.flac", take))[SKIPPED]["sung"] == 0  # the setup: the line is skipped
    outcome, output = run(tmp_path, take)
    assert outcome.fixed and outcome.copy_line in (2, 10, 14)  # one of the line's sung copies
    fixed = hear(output)
    assert fixed[SKIPPED]["sung"] == 1  # heard now
    assert all(line["sung"] == 1 for index, line in enumerate(fixed) if index != SKIPPED)  # every other line still sung


def test_the_take_stays_exact_outside_the_patch(tmp_path):
    take = song({SKIPPED})
    outcome, output = run(tmp_path, take)
    fixed, _ = soundfile.read(str(output), dtype="float32", always_2d=True)
    before = slice(0, int((LINES[SKIPPED]["start"] - 1.5) * RATE))
    after = slice(int((LINES[SKIPPED]["end"] + 1.5) * RATE), len(take))
    # PCM_16 on both sides: equal to its last bit, nothing outside the patch remade.
    assert np.max(np.abs(fixed[before] - take[before])) < 1e-3 and np.max(np.abs(fixed[after] - take[after])) < 1e-3


def test_with_no_sung_copy_nothing_is_written_and_the_take_stays(tmp_path):
    take = song({SKIPPED, 1, 9, 13})  # every copy of the line skipped too: nothing of the take's own to lay in
    outcome, output = run(tmp_path, take)
    assert not outcome.fixed and outcome.copy_line is None
    assert not output.exists()
    assert not (tmp_path / "scratch").exists()  # its scratch cleared


def test_a_line_with_no_time_is_refused_loudly_as_the_window_never_offers_it(tmp_path):
    # Where the engine's timing failed or wasn't believed, the hearing times every line but a skipped one, which it never
    # heard (every song of the 8 GB release gate, 2026-11-18): the copy would have no gap to go over, and the press crashed.
    source = write(tmp_path / "take.flac", song({SKIPPED}))
    untimed = [{**line, "start": None, "end": None} if index == SKIPPED else line for index, line in enumerate(LINES)]
    with pytest.raises(ValueError, match="line_fix_untimed"):
        fix_line(source, tmp_path / "fixed.flac", bpm=BPM, index=SKIPPED, lines=untimed, heard=hear(source), hear=hear, cancelled=lambda: False,
                 scratch=tmp_path / "scratch")
    assert not (tmp_path / "fixed.flac").exists() and not (tmp_path / "scratch").exists()


def test_a_copy_that_isnt_heard_in_place_is_never_offered(tmp_path):
    take = song({SKIPPED})

    def deaf_to_the_line(file: Path) -> list[dict]:
        verdict = hear(file)
        if file.name.startswith("final-"):
            verdict[SKIPPED]["sung"] = 0  # laid in, but the recognizer doesn't hear it there
        return verdict
    outcome, output = run(tmp_path, take, hearing=deaf_to_the_line)
    assert not outcome.fixed and not output.exists()


def test_a_copy_that_loses_a_line_beside_it_is_rejected(tmp_path):
    take = song({SKIPPED})

    def loses_the_next(file: Path) -> list[dict]:
        verdict = hear(file)
        if file.name.startswith("final-"):
            verdict[SKIPPED + 1]["sung"] = 0
        return verdict
    outcome, output = run(tmp_path, take, hearing=loses_the_next)
    assert not outcome.fixed and not output.exists()


def test_a_copy_over_other_chords_is_never_laid_in(tmp_path):
    take = song({SKIPPED})
    # The copies' chords changed: line 1, 9 and 13's stretches get another chord under them than the gap's.
    seconds = np.arange(int(2.0 * RATE)) / RATE
    for line in (1, 9, 13):
        start = int(LINES[line]["start"] * RATE)
        other = 0.3 * np.sin(2 * np.pi * 233.1 * seconds)
        take[start:start + len(seconds)] += np.stack([other, other], axis=1).astype(np.float32)
    heard_files = []
    outcome, _ = run(tmp_path, take, hearing=lambda file: heard_files.append(file.name) or hear(file))
    assert not outcome.fixed
    assert heard_files == []  # the cheapest test first: none laid in, measured or heard


def test_cancel_stops_before_the_next_copy(tmp_path):
    take = song({SKIPPED})
    with pytest.raises(FixCancelled):
        run(tmp_path, take, cancelled=lambda: True)
    assert not (tmp_path / "fixed.flac").exists()


def test_each_copy_is_heard_once_in_its_final_form_after_passing_the_measures(tmp_path):
    """The hearing last (the brief › Speed): one hearing of the form that would be offered, never one before the
    fine-tune and another after; the first copy heard ends it."""
    take = song({SKIPPED})
    heard_files = []
    outcome, output = run(tmp_path, take, hearing=lambda file: heard_files.append(file.name) or hear(file))
    assert outcome.fixed
    assert len(heard_files) == 1 and heard_files[0].startswith("final-")
    assert hear(output)[SKIPPED]["sung"] == 1  # what was heard is what was written


def test_a_takes_basics_are_worked_out_once_and_kept(tmp_path, monkeypatch):
    from music_engine import line_fix
    take = song({SKIPPED})
    source = write(tmp_path / "take.flac", take)
    worked = []
    real = line_fix.take_basics
    monkeypatch.setattr(line_fix, "take_basics", lambda original, rate: worked.append(1) or real(original, rate))
    line_fix._BASICS.clear()
    assert line_fix.offers_a_fix(hear(source))  # its skipped line is sung elsewhere: it shows the button
    line_fix.prepare(source)  # the idle moment after its hearing
    fix_line(source, tmp_path / "fixed.flac", bpm=BPM, index=SKIPPED, lines=LINES, heard=hear(source), hear=hear, cancelled=lambda: False, scratch=tmp_path / "s")
    assert worked == [1]  # the press used what was kept


def test_a_take_without_the_button_isnt_prepared():
    from music_engine.line_fix import offers_a_fix
    assert not offers_a_fix([{"text": "Open road", "sung": 1}, {"text": "Windows down", "sung": 0}])  # skipped, sung nowhere else
    assert not offers_a_fix([{"text": "Open road", "sung": 1}, {"text": "Open road", "sung": 1}])  # nothing skipped


def test_lines_in_any_script_match_only_their_own_copies():
    from music_engine.line_seams import words
    assert words("바다로 가는 길") == words("바다로  가는 길!") != words("함께 노래해")
    assert words("أغنية للطريق") != words("نغني معا") and words("Песня о дороге") != words("Поём вместе")
    assert words("Open road, ahead") == words("open road ahead")
