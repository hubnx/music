"""How long Demucs (htdemucs, MIT) takes to separate a whole song's voice on this computer, for the "voice first"
hearing's cost limit (at most 30 s on a Mac, run after the take starts
playing). .github/workflows/demucs-timing.yml runs it on GitHub's Apple-chip machine, as this Mac has an Intel chip and no
paid machine runs tests. On the chip's GPU (MPS) where PyTorch can reach it, else on its processor: an upper bound.

    python demucs_timing.py <folder of songs> [how many]"""
from __future__ import annotations

import os
import sys
import time
from pathlib import Path

os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")  # an operation MPS lacks runs on the processor, said by PyTorch

import soundfile  # noqa: E402
import torch  # noqa: E402
import torchaudio  # noqa: E402
from demucs.apply import apply_model  # noqa: E402
from demucs.pretrained import get_model  # noqa: E402


def main(folder: str, count: str = "3") -> None:
    device = "mps" if torch.backends.mps.is_available() else "cpu"
    print(f"device: {device} (MPS built {torch.backends.mps.is_built()}, available {torch.backends.mps.is_available()}); "
          f"processor threads {torch.get_num_threads()}", flush=True)
    started = time.monotonic()
    separator = get_model("htdemucs").to(device).eval()
    print(f"model loaded in {time.monotonic() - started:.1f} s", flush=True)
    songs = sorted(Path(folder).rglob("*.flac"))[:int(count)]
    for song in songs:
        started = time.monotonic()
        audio, rate = soundfile.read(str(song), dtype="float32", always_2d=True)
        music = torch.from_numpy(audio.T.copy())
        music = music.repeat(2, 1) if music.shape[0] == 1 else music
        music = torchaudio.functional.resample(music, rate, separator.samplerate)
        with torch.inference_mode():
            stems = apply_model(separator, music[None].to(device), device=device, split=True, overlap=0.25, progress=False)[0]
        stems[separator.sources.index("vocals")].cpu()
        print(f"{song.name}: {len(audio) / rate:.0f} s of song separated in {time.monotonic() - started:.1f} s on {device}", flush=True)


if __name__ == "__main__":
    main(*sys.argv[1:3])
