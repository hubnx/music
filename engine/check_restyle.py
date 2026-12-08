"""Restyle, tried on a rented card before it's built (docs/features/takes-and-editing.md › Next): ACE-Step's
cover task makes a finished song again in another style, its words, tempo and key kept and its length
locked to the source's. Its two strengths:
audio_cover_strength, the share of the steps that see the source's structure, and cover_noise_strength,
how near the source the first step starts. Three songs are made through the engine's own code, as a
first take is, then each made again in two other styles across a grid of both strengths, with a new seed
as another take has, and every result measured:
- the words: the lines the recognizer hears sung, as the app hears every take, against the source's;
- the tune: how alike the two takes' harmony is, frame by frame (chroma, 0 to 1; songs that share nothing
  score the floor printed beside it);
- the sound: how far the take's sound moved from the source's, and how much nearer the new style's words it
  sounds than the old style's, against where the source stood (CLAP, LAION's general model);
- the voice: the recognizer's confidence in the words it heard, which a garbled or detuned voice lowers.
Run by check_on_modal.py --restyle with the engine's Python, from the engine's folder:
    python check_restyle.py <models folder> <out folder> [<cover strengths> <noise strengths>, as 0.25,1.0 0.1,0.2]
It writes each take as Ogg Vorbis beside a JSON report (report.json, saved after every take, so a later
failure keeps what was measured) for the machine to send back. The tune and the sound measured again on
this Mac from the kept takes (a run's report.json and its Ogg files), its summary printed:
    python check_restyle.py --measure local/engine-check/<card>-restyle"""
from __future__ import annotations

import json
import logging
import os
import shutil
import sys
import time
from pathlib import Path

from check_audio import ogg

LENGTH_SECONDS = 75
# (the idea, two other styles to make it again in)
SOURCES = [
    ("an upbeat pop song about a summer road trip",
     ["country, acoustic guitar, banjo, fiddle, warm male vocal", "80s synthwave, analog synthesizers, drum machine, dreamy female vocal"]),
    ("a sad country ballad about leaving home",
     ["lo-fi hip hop, mellow jazzy piano, soft drums, intimate vocal", "epic orchestral, strings, brass, choir, cinematic"]),
    ("a rock anthem for my soccer team",
     ["reggae, offbeat guitar, deep bass, relaxed vocal", "acoustic folk, fingerpicked guitar, gentle vocal"]),
]
COVER_STRENGTHS = (0.25, 0.5, 1.0)  # ACE-Step's tutorial: 0.2 for a style transfer, 1.0 to follow the source
NOISE_STRENGTHS = (0.0, 0.4, 0.7)  # 0: pure noise, as a new song starts; nearer 1, nearer the source's own sound
# The general model: LAION's music one, as Hugging Face converted it, put every text at a cosine near 0 to
# every song, a piano piece as near heavy metal as piano (2026-11-12); this one put that piece at 0.39 to
# "calm solo piano", -0.02 to heavy metal and 0.06 to upbeat pop.
CLAP_MODEL = "laion/larger_clap_general"
CLAP_RATE, CLAP_WINDOW_SECONDS = 48_000, 10
CHROMA_RATE, CHROMA_FFT = 22_050, 4096


def chroma(file: Path):
    """Each frame's energy in the 12 pitch classes, A1 to about B6 (the tune and the chords), unit length;
    frames with next to no energy left out of the comparison (their weight is 0)."""
    import soundfile
    import torch
    import torchaudio

    samples, rate = soundfile.read(str(file), dtype="float32", always_2d=True)
    mono = torchaudio.functional.resample(torch.from_numpy(samples.mean(axis=1)), rate, CHROMA_RATE)
    power = torch.stft(mono, n_fft=CHROMA_FFT, hop_length=CHROMA_FFT // 2, window=torch.hann_window(CHROMA_FFT),
                       return_complex=True).abs() ** 2
    frequencies = torch.fft.rfftfreq(CHROMA_FFT, 1 / CHROMA_RATE)
    used = (frequencies > 55) & (frequencies < 2000)
    pitch_class = ((torch.round(12 * torch.log2(frequencies[used] / 440)) + 69) % 12).long()
    classes = torch.zeros(12, power.shape[1]).index_add_(0, pitch_class, power[used])
    energy = classes.sum(dim=0)
    weight = (energy > energy.max() * 1e-3).float()
    return classes / classes.norm(dim=0).clamp(min=1e-9), weight


def tune_kept(source, made) -> float:
    (a, weight_a), (b, weight_b) = source, made
    frames = min(a.shape[1], b.shape[1])
    weight = weight_a[:frames] * weight_b[:frames]
    cosine = (a[:, :frames] * b[:, :frames]).sum(dim=0)
    return round(float((cosine * weight).sum() / weight.sum().clamp(min=1)), 3)


class Clap:
    def __init__(self, cache: Path | None):
        import torch
        from transformers import ClapModel, ClapProcessor

        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        where = {"cache_dir": str(cache)} if cache else {}
        self.model = ClapModel.from_pretrained(CLAP_MODEL, **where).to(self.device).eval()
        self.processor = ClapProcessor.from_pretrained(CLAP_MODEL, **where)

    def audio(self, file: Path):
        """The take's sound, as five 10-s windows across it, averaged."""
        import soundfile
        import torch
        import torchaudio

        samples, rate = soundfile.read(str(file), dtype="float32", always_2d=True)
        mono = torchaudio.functional.resample(torch.from_numpy(samples.mean(axis=1)), rate, CLAP_RATE).numpy()
        window = CLAP_WINDOW_SECONDS * CLAP_RATE
        starts = [int(fraction * max(len(mono) - window, 0)) for fraction in (0.1, 0.3, 0.5, 0.7, 0.9)]
        # Its feature extractor and tokenizer directly: the processor's own argument names change between versions.
        inputs = self.processor.feature_extractor([mono[start:start + window] for start in starts], sampling_rate=CLAP_RATE,
                                                  return_tensors="pt").to(self.device)
        with torch.no_grad():
            features = self.model.get_audio_features(**inputs)
        features = torch.nn.functional.normalize(features, dim=-1).mean(dim=0)
        return torch.nn.functional.normalize(features, dim=0)

    def text(self, words: str):
        import torch

        inputs = self.processor.tokenizer([words], return_tensors="pt", padding=True).to(self.device)
        with torch.no_grad():
            features = self.model.get_text_features(**inputs)
        return torch.nn.functional.normalize(features[0], dim=0)


def heard(engine, file: Path, lyrics: str, language: str) -> dict:
    """The take heard as the app hears it (hearing.py), with the recognizer's mean confidence in its words."""
    from music_engine.hearing import mono_16k
    from music_engine.lyrics_heard import lines_heard

    transcript = engine.hearer._transcribe(mono_16k(file), language)
    lines = lines_heard(lyrics, transcript)
    words = [piece for segment in transcript["segments"] for piece in segment.get("words", [])]
    confidence = sum(piece.get("probability", 0.0) for piece in words) / len(words) if words else 0.0
    return {"lines_sung": sum(line["sung"] > 0 for line in lines), "lines": len(lines), "words_heard": len(words),
            "confidence": round(confidence, 3)}


def main() -> None:
    models, out = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
    covers = tuple(float(value) for value in sys.argv[3].split(",")) if len(sys.argv) > 3 else COVER_STRENGTHS
    noises = tuple(float(value) for value in sys.argv[4].split(",")) if len(sys.argv) > 4 else NOISE_STRENGTHS
    out.mkdir(parents=True, exist_ok=True)
    logging.basicConfig(stream=sys.stderr, level=logging.INFO, format="%(asctime)s check_restyle %(message)s")
    os.environ["ACESTEP_CHECKPOINTS_DIR"] = str(models)
    from acestep.constants import TASK_INSTRUCTIONS
    from acestep.inference import GenerationConfig, GenerationParams, generate_music
    from music_engine.acestep_engine import SOUND_MODEL_STEPS, load_engine, read_computer
    from music_engine.computer import settings_for
    from music_engine.models import download_missing_models
    from music_engine.protocol import MakeSong

    computer, tier = read_computer()
    settings = settings_for(computer, tier)
    download_missing_models(models, settings.text_model, lambda *event, **fields: None, computer.kind)
    engine = load_engine(models, computer, settings)
    report: dict = {"sources": [], "restyles": []}
    save = lambda: (out / "report.json").write_text(json.dumps(report, indent=1, ensure_ascii=False))  # noqa: E731

    texts: dict[str, dict] = {}
    for number, (idea, styles) in enumerate(SOURCES, 1):
        name = f"source-{number}"
        file = out / f"{name}.flac"

        def keep_text(event: str, **fields) -> None:
            if event == "song_text":
                texts[name] = fields

        made, _ = engine.make_song(MakeSong(request_id=name, output_file=str(file), idea=idea, length_seconds=LENGTH_SECONDS,
                                            seed=1000 + number), keep_text, lambda: False)
        text = texts[name]
        report["sources"].append({"name": name, "idea": idea, "caption": text["caption"], "lyrics": text["lyrics"],
                                  "language": text["language"], "bpm": text["bpm"], "key": text["key"],
                                  "length_seconds": made["length_seconds"], "seconds": made["seconds"]["total"],
                                  **heard(engine, file, text["lyrics"], text["language"])})
        save()

    for number, (idea, styles) in enumerate(SOURCES, 1):
        source = report["sources"][number - 1]
        source_file = out / f"{source['name']}.flac"
        for style_number, style in enumerate(styles, 1):
            for cover in covers:
                for noise in noises:
                    name = f"{source['name']}-style-{style_number}-cover-{cover}-noise-{noise}"
                    seed = 7000 + number * 10 + style_number
                    params = GenerationParams(
                        caption=style, lyrics=source["lyrics"], instrumental=False, vocal_language=source["language"],
                        bpm=source["bpm"], keyscale=source["key"] or "", timesignature=texts[source["name"]]["time_signature"] or "",
                        duration=source["length_seconds"], inference_steps=SOUND_MODEL_STEPS, seed=seed, thinking=False,
                        use_cot_metas=False, use_cot_caption=False, use_cot_language=False,
                        task_type="cover", src_audio=str(source_file), instruction=TASK_INSTRUCTIONS["cover"],
                        audio_cover_strength=cover, cover_noise_strength=noise)
                    config = GenerationConfig(batch_size=1, use_random_seed=False, seeds=[seed], audio_format="flac")
                    workspace = out / f".making-{name}"
                    started = time.perf_counter()
                    result = generate_music(engine.sound, engine.text, params, config, save_dir=str(workspace))
                    seconds = round(time.perf_counter() - started, 1)
                    entry = {"name": name, "source": source["name"], "style": style, "cover": cover, "noise": noise,
                             "seed": seed, "seconds": seconds}
                    if not result.success:
                        report["restyles"].append({**entry, "failed": str(result.error)})
                        continue
                    file = out / f"{name}.flac"
                    os.replace(result.audios[0]["path"], file)
                    shutil.rmtree(workspace, ignore_errors=True)
                    report["restyles"].append({**entry, **heard(engine, file, source["lyrics"], source["language"])})
                    save()
                    print(json.dumps(report["restyles"][-1]), file=sys.stderr, flush=True)

    # The tune and the sound, once every take is made: CLAP loads beside the models only now.
    measure(report, out, models / "clap")
    save()
    for path in out.glob("*.flac"):
        ogg(path, path.with_suffix(".ogg"))
        path.unlink()



def measure(report: dict, folder: Path, cache: Path | None) -> None:
    """Each take's tune and sound against its source's, from the takes in the folder (FLAC on the card, the
    Ogg Vorbis sent back on this Mac), written into the report."""
    takes = {path.stem: path for path in sorted(folder.glob("*.flac")) or sorted(folder.glob("*.ogg"))}
    clap = Clap(cache)
    chromas = {name: chroma(path) for name, path in takes.items()}
    sounds = {name: clap.audio(path) for name, path in takes.items()}
    for source in report["sources"]:
        source["clap_own_caption"] = round(float(sounds[source["name"]] @ clap.text(source["caption"])), 3)
        others = [other["name"] for other in report["sources"] if other is not source]
        source["tune_floor"] = round(sum(tune_kept(chromas[source["name"]], chromas[other]) for other in others) / len(others), 3)
        source["sound_floor"] = round(sum(1 - float(sounds[source["name"]] @ sounds[other]) for other in others) / len(others), 3)
    by_name = {source["name"]: source for source in report["sources"]}
    for entry in report["restyles"]:
        if "failed" in entry:
            continue
        source = by_name[entry["source"]]
        style, old = clap.text(entry["style"]), clap.text(source["caption"])
        entry["tune_kept"] = tune_kept(chromas[source["name"]], chromas[entry["name"]])
        entry["sound_moved"] = round(1 - float(sounds[entry["name"]] @ sounds[source["name"]]), 3)
        entry["clap_new_style"] = round(float(sounds[entry["name"]] @ style), 3)
        entry["clap_old_style"] = round(float(sounds[entry["name"]] @ old), 3)
        # Where the source itself stood between the two styles: the restyle's move is against that.
        entry["source_new_minus_old"] = round(float(sounds[source["name"]] @ style - sounds[source["name"]] @ old), 3)
        entry["style_moved"] = round(entry["clap_new_style"] - entry["clap_old_style"] - entry["source_new_minus_old"], 3)


def summary(report: dict) -> str:
    """One line a source, then the restyles by strength, averaged over the songs and styles."""
    lines = [f"{source['name']} \"{source['idea']}\": {source['lines_sung']} of {source['lines']} lines sung, confidence "
             f"{source['confidence']}, tune floor {source.get('tune_floor')}, sound floor {source.get('sound_floor')}, "
             f"{source['length_seconds']:.0f} s in {source['seconds']} s" for source in report["sources"]]
    made = [entry for entry in report["restyles"] if "failed" not in entry]
    lines.append(f"{len(made)} of {len(report['restyles'])} restyles made")
    lines.append("cover noise: lines sung (share of the source's) · tune kept · sound moved · style moved · confidence · seconds")
    sung_by_source = {source["name"]: source["lines_sung"] for source in report["sources"]}
    for strengths in sorted({(entry["cover"], entry["noise"]) for entry in made}):
        group = [entry for entry in made if (entry["cover"], entry["noise"]) == strengths]
        # The tune and the sound are measured last: a run that failed there has only the words.
        mean = lambda key: (f"{sum(entry[key] for entry in group) / len(group):+.3f}" if all(key in entry for entry in group) else "—")  # noqa: E731
        kept = sum(entry["lines_sung"] / max(sung_by_source[entry["source"]], 1) for entry in group) / len(group)
        worst = min(entry["lines_sung"] / max(sung_by_source[entry["source"]], 1) for entry in group)
        lines.append(f"{strengths[0]:<5} {strengths[1]:<5} {kept:.0%} (worst {worst:.0%}) · {mean('tune_kept')} · {mean('sound_moved')} · "
                     f"{mean('style_moved')} · {mean('confidence')} · {mean('seconds')}")
    return "\n".join(lines)


if __name__ == "__main__":
    if sys.argv[1:2] == ["--measure"]:
        run = Path(sys.argv[2])
        measured = json.loads((run / "report.json").read_text())
        measure(measured, run, None)
        (run / "report.json").write_text(json.dumps(measured, indent=1, ensure_ascii=False))
        (run / "summary.txt").write_text(summary(measured) + "\n")
        print(summary(measured))
    else:
        main()
