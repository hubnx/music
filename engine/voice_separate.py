"""Each copy of each take with its voice separated by Demucs (htdemucs, MIT), for check_hearing_repeatable.py's "voice
first" way: the recognizer then hears the singer without the band (the hearing check's
last run). Times each separation of a whole take and the card memory it peaks at, the costs a pass would ship with.
Run on the card in the measurement environment, never the engine's.

    python voice_separate.py <in.json> <out.json> <folder for the voices>
in: [{"take", "copies": {copy: file}}]; out: the same with each copy's voice file, its seconds, and the peak card MB."""
from __future__ import annotations

import json
import sys
import time
import traceback
from pathlib import Path

import soundfile
import torch
import torchaudio


def main(source: str, target: str, folder: str) -> None:
    device = "cuda" if torch.cuda.is_available() else "cpu"
    from demucs.apply import apply_model
    from demucs.pretrained import get_model

    separator = get_model("htdemucs").to(device).eval()
    out = Path(folder)
    out.mkdir(parents=True, exist_ok=True)
    takes = json.loads(Path(source).read_text())
    for take in takes:
        voices, seconds, peak = {}, {}, 0
        for copy, file in take["copies"].items():
            try:
                if device == "cuda":
                    torch.cuda.reset_peak_memory_stats()
                started = time.monotonic()
                audio, rate = soundfile.read(file, dtype="float32", always_2d=True)
                music = torch.from_numpy(audio.T.copy())
                music = music.repeat(2, 1) if music.shape[0] == 1 else music
                music = torchaudio.functional.resample(music, rate, separator.samplerate)
                with torch.inference_mode():
                    stems = apply_model(separator, music[None].to(device), device=device, split=True, overlap=0.25, progress=False)[0]
                voice = stems[separator.sources.index("vocals")].mean(dim=0).cpu().numpy()
                seconds[copy] = round(time.monotonic() - started, 2)
                peak = max(peak, round(torch.cuda.max_memory_allocated() / 2 ** 20)) if device == "cuda" else 0
                path = out / f"{take['take']} {copy}.flac"
                soundfile.write(str(path), voice, separator.samplerate, format="FLAC", subtype="PCM_24")
                voices[copy] = str(path)
            except Exception as error:  # said, the other copies still separated
                take.setdefault("failed", {})[copy] = f"{type(error).__name__}: {error}\n{traceback.format_exc()[-1000:]}"
        take |= {"copies": voices, "seconds": seconds, "peak_mb": peak if device == "cuda" else None}
    Path(target).write_text(json.dumps(takes))


if __name__ == "__main__":
    main(*sys.argv[1:4])
