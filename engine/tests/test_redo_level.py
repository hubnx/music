"""A redone stretch's loudness matched at its edges (music_engine/redo_level.py): the patch a listener hears
removed, the rest of the take untouched, the redo's own shape kept inside."""
import numpy as np
import soundfile

from music_engine.redo_level import match_redo_level

RATE = 48_000


def noise(seconds: float, level: float, seed: int = 1) -> np.ndarray:
    return (np.random.default_rng(seed).standard_normal((int(seconds * RATE), 2)) * level).astype(np.float32)


def write(path, audio) -> None:
    soundfile.write(path, audio, RATE, subtype="PCM_24", format="FLAC")


def db(audio: np.ndarray, first: float, last: float) -> float:
    piece = audio[int(first * RATE):int(last * RATE)].mean(axis=1)
    return float(20 * np.log10(np.sqrt(np.mean(np.square(piece)))))


def test_a_redone_part_that_came_back_louder_meets_the_take_at_its_edges(tmp_path):
    source, redone = tmp_path / "take.flac", tmp_path / "redo.flac"
    original = noise(30, 0.05)
    made = original.copy()
    made[10 * RATE:20 * RATE] = noise(10, 0.2, seed=2)  # 12 dB louder: the patch
    write(source, original)
    write(redone, made)
    start_db, end_db = match_redo_level(source, redone, 10.0, 20.0)
    assert -12.5 < start_db < -11.5 and -12.5 < end_db < -11.5
    matched, _ = soundfile.read(redone, dtype="float32", always_2d=True)
    assert abs(db(matched, 10.3, 11.5) - db(original, 10.3, 11.5)) < 0.5
    assert abs(db(matched, 18.5, 19.7) - db(original, 18.5, 19.7)) < 0.5
    # The kept parts are as they were, to the last sample a FLAC holds.
    assert np.allclose(matched[:10 * RATE], made[:10 * RATE], atol=1e-6)
    assert np.allclose(matched[20 * RATE:], made[20 * RATE:], atol=1e-6)


def test_the_redo_keeps_its_own_rise_inside(tmp_path):
    source, redone = tmp_path / "take.flac", tmp_path / "redo.flac"
    original = noise(30, 0.05)
    made = original.copy()
    made[10 * RATE:20 * RATE] = noise(10, 0.1, seed=2)
    made[14 * RATE:16 * RATE] *= 2  # a peak in the middle of the redone part, 6 dB above its edges
    write(source, original)
    write(redone, made)
    match_redo_level(source, redone, 10.0, 20.0)
    matched, _ = soundfile.read(redone, dtype="float32", always_2d=True)
    assert 5.5 < db(matched, 14.2, 15.8) - db(matched, 10.3, 11.5) < 6.5


def test_a_stretch_at_the_songs_start_is_matched_by_its_one_kept_edge(tmp_path):
    source, redone = tmp_path / "take.flac", tmp_path / "redo.flac"
    original = noise(20, 0.05)
    made = original.copy()
    made[:8 * RATE] = noise(8, 0.1, seed=2)
    write(source, original)
    write(redone, made)
    corrections = match_redo_level(source, redone, 0.0, 8.0)
    assert corrections is not None and corrections[0] == corrections[1]  # the one kept edge's, across the stretch
    matched, _ = soundfile.read(redone, dtype="float32", always_2d=True)
    assert abs(db(matched, 6.5, 7.7) - db(original, 6.5, 7.7)) < 0.5


def test_silence_on_either_side_is_matched_to_nothing(tmp_path):
    source, redone = tmp_path / "take.flac", tmp_path / "redo.flac"
    original = noise(20, 0.05)
    original[5 * RATE:12 * RATE] = 0  # the original was silent where the redo now sings
    made = original.copy()
    made[5 * RATE:12 * RATE] = noise(7, 0.2, seed=2)
    write(source, original)
    write(redone, made)
    before = soundfile.read(redone, dtype="float32", always_2d=True)[0]
    assert match_redo_level(source, redone, 5.0, 12.0) is None
    assert np.array_equal(soundfile.read(redone, dtype="float32", always_2d=True)[0], before)


def test_a_redo_already_at_the_takes_level_is_left_alone(tmp_path):
    source, redone = tmp_path / "take.flac", tmp_path / "redo.flac"
    original = noise(20, 0.05)
    made = original.copy()
    made[5 * RATE:12 * RATE] = noise(7, 0.05, seed=2)
    write(source, original)
    write(redone, made)
    assert match_redo_level(source, redone, 5.0, 12.0) is None
