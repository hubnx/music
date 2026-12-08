"""A stand-in for torchaudio's resampling, enough for the stand-in recognizer: every nth sample. The
stand-in torch's from_numpy hands the array through, so the engine's hearing runs on plain NumPy here."""
from types import SimpleNamespace


def _resample(waveform, orig_freq, new_freq):
    return waveform[:: max(1, round(orig_freq / new_freq))]


functional = SimpleNamespace(resample=_resample)
