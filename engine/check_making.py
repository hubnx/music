"""Three things *Making a song* would build, tried on a rented card first (docs/features/making-songs.md › Next):
- **A name sung as typed**: how often the text model keeps a name given in the idea (an occasion starter's
  name box), as the app would phrase it and with the name asked for outright, each four times: the share
  kept in one writing tells how many writings a name box needs (a birthday song for Maya once sang Brandy).
- **The singer's voice**: the same songs, seeds and words with "female vocal" or "male vocal" at the end of
  the style, the vocals pulled out (Demucs) and their pitch measured (YIN): does the model follow the tag?
- **An exact length for No singing**: instrumentals asked at 30, 45 and 60 s, made as ACE-Step makes them
  (before the engine's fade): exactly that long, and does the music end, or stop mid-phrase (the last
  second's loudness against the piece's)?
Run by check_on_modal.py --making with the engine's Python, from the engine's folder:
    python check_making.py <models folder> <out folder>
It writes report.json (saved after every step, so a later failure keeps what was measured), and the songs
and instrumentals as Ogg Vorbis, into the out folder."""
from __future__ import annotations

import json
import logging
import os
import re
import shutil
import sys
import time
from pathlib import Path

from check_audio import ogg

NAME_CASES = [  # (an occasion starter's words, the name typed in its box)
    ("a happy birthday song for {name}", "Maya"),
    ("a happy birthday song for {name}", "Oluwaseun"),
    ("a happy birthday song for {name}", "Siobhan"),
    ("a happy birthday song for {name}", "Grandpa Joe"),
    ("a proud graduation song for {name}", "Priya"),
    ("a proud graduation song for {name}", "Mateo"),
    ("a romantic wedding song for {name}", "Emma and Noah"),
    ("a romantic wedding song for {name}", "Chloé and Kai"),
    ("an anniversary love song for {name}", "Rose"),
    ("a thank-you song for {name}", "Mr. Thompson"),
]
NAME_PHRASINGS = ("{starter}", "{starter}. Sing the name {name} in the chorus.")
WRITINGS_EACH = 4
VOICE_IDEAS = ["an upbeat pop song about a summer road trip", "a heartfelt acoustic ballad about coming home"]
VOICE_SEEDS = (11, 22, 33)
VOICES = ("female vocal", "male vocal")
VOICE_WORDS = re.compile(r"\b(fe)?male (lead )?(vocals?|voice|singer)\b|\b(female|male|woman|man|boy|girl)\b", re.IGNORECASE)
VOICE_SECONDS = 60
INSTRUMENTALS = ["a calm solo piano piece", "an upbeat electronic track with a driving beat", "a warm acoustic guitar instrumental"]
INSTRUMENTAL_LENGTHS = (30, 45, 60)


def name_kept(lyrics: str, name: str) -> dict:
    """Each part of the name (two names for a wedding), as typed and without its accents."""
    import unicodedata

    plain = lambda text: unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()  # noqa: E731
    parts = [part for part in re.split(r"\s+and\s+", name) if part]
    as_typed = all(re.search(rf"(?<!\w){re.escape(part.lower())}(?!\w)", lyrics.lower()) for part in parts)
    unaccented = all(re.search(rf"(?<!\w){re.escape(plain(part))}(?!\w)", plain(lyrics)) for part in parts)
    return {"as_typed": as_typed, "unaccented": unaccented}


def yin_pitch(vocals, rate: int) -> float | None:
    """The median pitch of the sung frames, in Hz (YIN, 70–1000 Hz); None when too few frames are sung."""
    import numpy

    frame, hop = 2048, 512
    lags = numpy.arange(int(rate / 1000), int(rate / 70))
    pitches = []
    level = numpy.sqrt(numpy.mean(vocals ** 2))
    for start in range(0, len(vocals) - frame - lags[-1], hop):
        chunk = vocals[start:start + frame + lags[-1]]
        if numpy.sqrt(numpy.mean(chunk[:frame] ** 2)) < level * 0.5:
            continue  # a quiet frame: a rest between phrases
        difference = numpy.array([numpy.sum((chunk[:frame] - chunk[lag:lag + frame]) ** 2) for lag in lags])
        cumulative = difference * numpy.arange(1, len(lags) + 1) / numpy.maximum(numpy.cumsum(difference), 1e-12)
        best = int(numpy.argmin(cumulative))
        if cumulative[best] < 0.15:
            pitches.append(rate / lags[best])
    return round(float(numpy.median(pitches)), 1) if len(pitches) > 50 else None


# Demucs's own server (dl.fbaipublicfiles.com) served an expired certificate from 2026-11-12; this copy on
# Hugging Face is the same file, checked against the SHA-256 its name begins with (8726e21a).
DEMUCS_WEIGHTS = {"repo": "anchor-flux/demucs-htdemucs", "revision": "55656a44063d91b8b73fa2ef46398ae477f4da2c",
                  "file": "htdemucs.th", "sha256": "8726e21a993978c7ba086d3872e7608d7d5bfca646ca4aca459ffda844faa8b4",
                  "named": "955717e8-8726e21a.th"}


class Separator:
    """Demucs (htdemucs) through its Python API, the file read by soundfile: no audio library of its own."""

    def __init__(self):
        import hashlib

        import torch
        from demucs.pretrained import get_model
        from huggingface_hub import hf_hub_download

        cached = Path(torch.hub.get_dir()) / "checkpoints" / DEMUCS_WEIGHTS["named"]
        if not cached.exists():
            fetched = Path(hf_hub_download(DEMUCS_WEIGHTS["repo"], DEMUCS_WEIGHTS["file"], revision=DEMUCS_WEIGHTS["revision"]))
            if hashlib.sha256(fetched.read_bytes()).hexdigest() != DEMUCS_WEIGHTS["sha256"]:
                raise RuntimeError("DEMUCS_WEIGHTS_CHANGED")
            cached.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(fetched, cached)
        self.model = get_model("htdemucs").to("cuda").eval()

    def vocals_pitch(self, file: Path) -> float | None:
        import soundfile
        import torch
        import torchaudio
        from demucs.apply import apply_model

        samples, rate = soundfile.read(str(file), dtype="float32", always_2d=True)
        wav = torchaudio.functional.resample(torch.from_numpy(samples.T.copy()), rate, self.model.samplerate)
        if wav.shape[0] == 1:
            wav = wav.repeat(2, 1)
        with torch.no_grad():
            sources = apply_model(self.model, wav[None].to("cuda"), device="cuda")[0]
        vocals = sources[self.model.sources.index("vocals")].mean(dim=0)
        voice_rate = 16_000  # plenty for a voice's pitch, and quicker
        return yin_pitch(torchaudio.functional.resample(vocals.cpu(), self.model.samplerate, voice_rate).numpy(), voice_rate)


def ending(file: Path) -> dict:
    """The last second's loudness against the piece's middle half, in dB: an ending falls well below."""
    import numpy
    import soundfile

    samples, rate = soundfile.read(str(file), dtype="float32", always_2d=True)
    mono = samples.mean(axis=1)
    rms = lambda part: float(numpy.sqrt(numpy.mean(part ** 2))) if part.size else 0.0  # noqa: E731
    middle = rms(mono[len(mono) // 4: 3 * len(mono) // 4])
    last = rms(mono[-rate:])
    return {"seconds": round(len(mono) / rate, 2),
            "last_second_db": round(20 * numpy.log10(max(last, 1e-9) / max(middle, 1e-9)), 1)}


def main() -> None:
    models, out = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
    out.mkdir(parents=True, exist_ok=True)
    logging.basicConfig(stream=sys.stderr, level=logging.INFO, format="%(asctime)s check_making %(message)s")
    os.environ["ACESTEP_CHECKPOINTS_DIR"] = str(models)
    from acestep.inference import GenerationConfig, GenerationParams, create_sample, generate_music
    from music_engine.acestep_engine import SOUND_MODEL_STEPS, TEXT_TEMPERATURE, load_engine, read_computer
    from music_engine.computer import settings_for
    from music_engine.models import download_missing_models
    from music_engine.protocol import MakeSong, SongText

    computer, tier = read_computer()
    settings = settings_for(computer, tier)
    download_missing_models(models, settings.text_model, lambda *event, **fields: None, computer.kind)
    engine = load_engine(models, computer, settings)
    report: dict = {"names": [], "voices": [], "instrumentals": []}
    save = lambda: (out / "report.json").write_text(json.dumps(report, indent=1, ensure_ascii=False))  # noqa: E731

    # A name sung as typed: the text model alone, as the engine asks it (language locked, its temperature).
    for starter, name in NAME_CASES:
        for phrasing in NAME_PHRASINGS:
            idea = phrasing.format(starter=starter.format(name=name), name=name)
            for writing in range(WRITINGS_EACH):
                started = time.perf_counter()
                result = create_sample(engine.text, query=idea, instrumental=False, vocal_language="en", temperature=TEXT_TEMPERATURE)
                report["names"].append({"idea": idea, "name": name, "phrasing": phrasing, "writing": writing,
                                        "seconds": round(time.perf_counter() - started, 1), "success": result.success,
                                        **(name_kept(result.lyrics, name) if result.success else {}),
                                        "caption": result.caption, "lyrics": result.lyrics})
        save()
        print(json.dumps({key: report["names"][-1].get(key) for key in ("idea", "as_typed")}), file=sys.stderr, flush=True)

    # The singer's voice: one text a song, so only the tag differs between a pair.
    separator = Separator()
    texts = {}
    for number, idea in enumerate(VOICE_IDEAS, 1):
        texts[number] = engine._write_text(MakeSong(request_id=f"text-{number}", output_file="", idea=idea), seed=500 + number)
    for number, idea in enumerate(VOICE_IDEAS, 1):
        text = texts[number]
        plain_caption = re.sub(r"\s*,\s*,", ",", VOICE_WORDS.sub("", text["caption"])).strip(" ,")
        for seed in VOICE_SEEDS:
            for voice in VOICES:
                name = f"voice-{number}-{seed}-{voice.split()[0]}"
                file = out / f"{name}.flac"
                song_text = SongText(caption=f"{plain_caption}, {voice}", lyrics=text["lyrics"], language=text["language"],
                                     bpm=text["bpm"], key=text["key"] or "", time_signature=text["time_signature"] or "")
                engine.make_song(MakeSong(request_id=name, output_file=str(file), length_seconds=VOICE_SECONDS, seed=seed, text=song_text),
                                 lambda *event, **fields: None, lambda: False)
                pitch = separator.vocals_pitch(file)
                report["voices"].append({"name": name, "idea": idea, "seed": seed, "voice": voice, "caption": song_text.caption,
                                         "vocals_pitch_hz": pitch})
                save()
                print(json.dumps(report["voices"][-1]), file=sys.stderr, flush=True)
    del separator

    # An exact length for No singing: ACE-Step's own output, before the engine's fade.
    for number, idea in enumerate(INSTRUMENTALS, 1):
        text = engine._write_text(MakeSong(request_id=f"instrumental-text-{number}", output_file="", idea=idea, instrumental=True), seed=900 + number)
        for length in INSTRUMENTAL_LENGTHS:
            name = f"instrumental-{number}-{length}s"
            params = GenerationParams(caption=text["caption"], lyrics=text["lyrics"], instrumental=True, vocal_language=text["language"],
                                      bpm=text["bpm"], keyscale=text["key"] or "", timesignature=text["time_signature"] or "",
                                      duration=length, inference_steps=SOUND_MODEL_STEPS, seed=900 + number, thinking=False,
                                      use_cot_metas=False, use_cot_caption=False, use_cot_language=False)
            workspace = out / f".making-{name}"
            result = generate_music(engine.sound, engine.text, params, GenerationConfig(batch_size=1, use_random_seed=False,
                                                                                        seeds=[900 + number], audio_format="flac"),
                                    save_dir=str(workspace))
            if not result.success:
                report["instrumentals"].append({"name": name, "failed": str(result.error)})
                continue
            file = out / f"{name}.flac"
            os.replace(result.audios[0]["path"], file)
            shutil.rmtree(workspace, ignore_errors=True)
            report["instrumentals"].append({"name": name, "idea": idea, "asked_seconds": length, "caption": text["caption"], **ending(file)})
            save()

    for path in out.glob("*.flac"):
        ogg(path, path.with_suffix(".ogg"))
        path.unlink()


if __name__ == "__main__":
    main()
