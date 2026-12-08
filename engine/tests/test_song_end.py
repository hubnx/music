"""How a song ends: a song still loud at its last moment fades out; one already quiet is left alone."""
import numpy as np
import soundfile

from music_engine.song_end import FADE_SECONDS, fade_out_ending

RATE = 48000


def tone(seconds: float, loudness: float = 0.5) -> np.ndarray:
    times = np.arange(int(seconds * RATE)) / RATE
    return np.repeat((loudness * np.sin(2 * np.pi * 440 * times)).astype(np.float32)[:, None], 2, axis=1)


def test_a_song_that_stops_loud_fades_out(tmp_path):
    path = tmp_path / "song.flac"
    soundfile.write(path, tone(10), RATE, subtype="PCM_16", format="FLAC")
    assert fade_out_ending(path)
    audio, _ = soundfile.read(path, always_2d=True)
    assert len(audio) == 10 * RATE and np.abs(audio[-100:]).max() < 0.01
    assert np.abs(audio[: -int(FADE_SECONDS * RATE)]).max() > 0.45  # the rest as loud as it was
    assert not list(tmp_path.glob(".fading-*"))


def test_a_song_that_already_ended_is_left_alone(tmp_path):
    path = tmp_path / "song.flac"
    soundfile.write(path, np.concatenate([tone(8), tone(2, loudness=0.0)]), RATE, subtype="PCM_16", format="FLAC")
    written = path.read_bytes()
    assert not fade_out_ending(path)
    assert path.read_bytes() == written
