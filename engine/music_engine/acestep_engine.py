"""Makes songs with ACE-Step 1.5, the first model behind the engine (docs/architecture.md › The parts).

No planner, which a blind test showed isn't needed (docs/architecture.md › Models): ACE-Step's Simple
Mode has its small text model write the lyrics, style, tempo and key, then the sound model makes the
music from them."""
import dataclasses
import math
import gc
import logging
import os
import secrets
import shutil
import subprocess
import sys
import threading
import time
from functools import partial
from pathlib import Path
from typing import Any, Callable

from . import mac_float16
from .computer import Computer, Settings, TierDefaults
from .hearing import KEEP_RECOGNISER_FROM_GB, Heard, Hearer
from .lyrics_filter import filtered, holds_blocked_terms
from .nvidia import driver_version
from .pace import Pace
from .protocol import FixLine, Hear, LONGEST_SONG_SECONDS, MakeSong, RedoPart, Restyle
from .redo_level import match_redo_level
from .song_end import fade_out_ending
from .writing_guard import guarded_writing
from .song_text import (SECONDS_PER_SUNG_LINE, lyrics_problem, plausible_bpm, refusal_rank, seconds_needed, singing_language, sung_lines,
                        with_name_line)

log = logging.getLogger("music_engine")
Report = Callable[..., None]

SOUND_MODEL = "acestep-v15-turbo"
SOUND_MODEL_STEPS = 8  # what the turbo model is made for
# Lyric timing (plausible_line_times): how long a sung line can believably take, how far it may start
# inside the one before, and the share of lines that must be believable for a song to show any times.
LINE_SECONDS = (0.8, 12.0)
LINE_OVERLAP_SECONDS = 0.5
LINES_TIMED_AT_LEAST = 0.6
# A first line this many times longer than the song's middle one started early; it's given this many.
LONG_LINE_FACTOR = 2.5
USUAL_LINE_FACTOR = 1.5
INSTRUMENTAL_LYRICS = "[Instrumental]"  # ACE-Step's own marker
# Cooler than ACE-Step's 0.85: in the text experiment it wrote fewer nonsense lines.
TEXT_TEMPERATURE = 0.7
# Writings tried while the lyrics fail song_text.lyrics_problem or hold a blocked term (lyrics_filter.py): for the
# chips' ideas a good one came within 2 for 82% of the styles' and 72% of the occasions', within 4 for 92% and
# 94%, mostly lyrics repeating themselves (check_writing.py, 2026-11-12). About 10 s each on an M3 Pro.
WRITING_ATTEMPTS = 4
# How far a restyle goes from its source (ACE-Step's cover task): the
# share of steps that see the source's structure, and how near the source the first step starts. Measured on
# a rented card: each step about doubles how far the sound and the style move; from
# 0.3 up the first step's start changes nothing more, and from 0.4 the take is the source, barely tinted.
RESTYLE_SETTINGS = {
    "close": {"audio_cover_strength": 1.0, "cover_noise_strength": 0.2},
    "balanced": {"audio_cover_strength": 1.0, "cover_noise_strength": 0.1},
    "free": {"audio_cover_strength": 0.25, "cover_noise_strength": 0.0},
}
# A song whose text suggests no length, or an odd one, gets one within these.
DEFAULT_LENGTH_SECONDS = 180
SUGGESTED_LENGTHS = (60, 240)
# For an empty idea; picked by the seed, so a remake with the same seed starts from the same idea.
SURPRISE_IDEAS = (
    "an upbeat pop song about a summer road trip",
    "a heartfelt acoustic ballad about coming home",
    "a funky disco song about dancing all night",
    "a laid-back lo-fi hip-hop song about a rainy afternoon",
    "an anthemic rock song about never giving up",
    "a dreamy synth-pop song about city lights at night",
    "a country song about a small town and old friends",
    "a soulful R&B love song",
    "an energetic dance song about the first warm day of spring",
    "a gentle folk song about the sea",
)


# A song whose text gave no tempo (a person's own lyrics can leave it out): Fix this line places its beats at this one.
FALLBACK_BPM = 120


class UnsupportedComputer(RuntimeError):
    """Neither an NVIDIA card nor an Apple chip: on a processor alone a song takes many minutes."""
    error = "unsupported_computer"


class UnusableNvidiaDriver(UnsupportedComputer):
    """An NVIDIA card that PyTorch can't reach, almost always because its driver is older than PyTorch's
    CUDA: more likely on Linux, where distributions keep older drivers, than on Windows."""
    error = "nvidia_driver_unusable"


class EngineFailed(RuntimeError):
    """A model didn't load."""


# What make_song and redo_part return: the song_done fields at once, and its lyric timing (None for an
# instrumental), an extra pass of the sound model that runs once no other song waits (__main__.serve):
# about 20 s of a song's 73 on an M3 Pro, kept from the person until then (the laptop test, 2026-11-04).
Made = tuple[dict[str, Any], Callable[[], "list[dict[str, Any]] | None"] | None]


class SongCancelled(Exception):
    pass


class SongFailed(RuntimeError):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def read_computer() -> tuple[Computer, TierDefaults]:
    import torch
    from acestep.gpu_config import get_gpu_config, resolve_lm_backend, set_global_gpu_config

    gpu = get_gpu_config()
    set_global_gpu_config(gpu)
    if torch.cuda.is_available():
        # ACE-Step's figure honors MAX_CUDA_VRAM, so one card can stand in for a smaller one.
        computer = Computer("nvidia", torch.cuda.get_device_name(0), round(gpu.gpu_memory_gb, 1))
    elif sys.platform == "darwin" and torch.backends.mps.is_available():
        computer = Computer("apple", _sysctl("machdep.cpu.brand_string"), round(int(_sysctl("hw.memsize")) / 2**30, 1))
    elif (driver := driver_version()) is not None:
        raise UnusableNvidiaDriver(f"an NVIDIA card with driver {driver}, which PyTorch's CUDA {torch.version.cuda} can't use")
    else:
        raise UnsupportedComputer("no NVIDIA graphics card and no Apple chip")
    tier = TierDefaults(
        tier=gpu.tier,
        offload=gpu.offload_to_cpu_default,
        offload_sound_model=gpu.offload_dit_to_cpu_default,
        int8=bool(gpu.quantization_default),
        compile=gpu.compile_model_default,
        text_model_backend=resolve_lm_backend(gpu.recommended_backend, gpu),
        text_model_on_card=bool(gpu.available_lm_models),
    )
    return computer, tier


def load_engine(models_folder: Path, computer: Computer, settings: Settings) -> "AceStepEngine":
    """Loads with ACE-Step's choices for the computer; if compiling or INT8 fails, as compiling can
    without a C compiler, loads again without them."""
    try:
        return AceStepEngine(models_folder, computer, settings)
    except Exception as error:
        if not (settings.compile or settings.int8):
            raise
        log.warning("engine_load_retry_plain %s", error)
        gc.collect()
        _empty_card_cache()
        plain = dataclasses.replace(settings, compile=False, int8=False,
                                    warnings=settings.warnings + ("plain_settings_after_load_failure",))
        return AceStepEngine(models_folder, computer, plain)


class AceStepEngine:
    def __init__(self, models_folder: Path, computer: Computer, settings: Settings):
        self.settings = settings
        # Loads the recognizer on the first hearing; a card too small to keep it beside the sound model lets it go after each.
        self.hearer = Hearer(models_folder, computer.kind,
                             keep_loaded=computer.kind == "apple" or computer.memory_gb >= KEEP_RECOGNISER_FROM_GB)
        self.warnings = list(settings.warnings)
        self.stage_rates: dict[str, float] = {}  # this computer's seconds per second of song, by stage (pace.py)
        if settings.mac_float16:
            mac_float16.ask_for_float16_decoder()
        import acestep
        from acestep.handler import AceStepHandler
        from acestep.llm_inference import LLMHandler

        self.sound, self.text = AceStepHandler(), LLMHandler()
        status, ok = self.sound.initialize_service(
            project_root=str(Path(acestep.__file__).resolve().parent.parent),
            config_path=SOUND_MODEL,
            device="auto",
            use_flash_attention=self.sound.is_flash_attention_available("auto"),
            compile_model=settings.compile,
            offload_to_cpu=settings.offload,
            offload_dit_to_cpu=settings.offload_sound_model,
            quantization="int8_weight_only" if settings.int8 else None,
        )
        if not ok:
            raise EngineFailed(f"sound model: {status}")
        status, ok = self.text.initialize(
            checkpoint_dir=str(models_folder),
            lm_model_path=settings.text_model,
            backend=settings.text_model_backend,
            device="auto" if settings.text_model_on_card else "cpu",
            offload_to_cpu=settings.offload,
        )
        if not ok:
            raise EngineFailed(f"text model: {status}")
        if settings.mac_float16:
            self._mac_float16()

    def _mac_float16(self) -> None:
        # Slower, not broken, when a cast fails: say so and carry on in float32.
        try:
            mac_float16.sound_model_in_float16(self.sound)
        except Exception as error:
            log.warning("mac_sound_model_float32 %s", error)
            self.warnings.append("mac_sound_model_float32")
        if not mac_float16.decoder_is_float16(self.sound):
            log.warning("mac_decoder_float32")
            self.warnings.append("mac_decoder_float32")

    def make_song(self, request: MakeSong, report: Report, cancelled: Callable[[], bool]) -> Made:
        started = time.perf_counter()
        seed = request.seed if request.seed is not None else secrets.randbelow(2**31)
        if request.text is None:
            report("progress", stage="writing", fraction=0.0)
            text = self._write_text(request, seed)
        else:
            # Another take keeps its song's words, style, tempo and key, so takes compare, and skips the
            # text model (the laptop test, 2026-11-04: written again, 80 BPM in C minor became
            # 70 in D minor, and took 13.6 s).
            text = {**dataclasses.asdict(request.text), "length_seconds": request.length_seconds}
        report("song_text", **text)
        if cancelled():
            raise SongCancelled
        written = time.perf_counter()
        length = request.length_seconds or suggested_length(text["length_seconds"])
        raised_from, lines_beyond = None, 0
        if not request.instrumental:
            length, raised_from, lines_beyond = length_for_words(length, text["lyrics"])
            if raised_from is not None:
                log.info("length_raised_for_words from=%s to=%s lines=%d", raised_from, length, sung_lines(text["lyrics"]))
            # The song says so only when the person chose the length; a length the song suggested itself is
            # raised unremarked ("you chose about 3:05" stood under a song left to decide: 2026-11-11).
            if request.length_seconds is None:
                raised_from = None
        made = self._make_music(text, length, seed, report, cancelled, instrumental=request.instrumental,
                                output_file=request.output_file, request_id=request.request_id)
        if cancelled():  # ACE-Step can't stop mid-song, so a late cancel drops the finished file
            Path(request.output_file).unlink(missing_ok=True)
            raise SongCancelled
        finished = time.perf_counter()
        time_lines = None if request.instrumental else partial(self._line_times, made, text["language"], length)
        return {
            "output_file": request.output_file,
            "length_seconds": length,
            "seed": seed,
            "length_raised_from": raised_from,
            "lines_beyond_length": lines_beyond,
            "seconds": {
                "writing": round(written - started, 1),
                "music": round(finished - written, 1),
                "decoding": round(made.get("time_costs", {}).get("dit_vae_decode_time_cost", 0.0), 1),
                "total": round(finished - started, 1),
            },
        }, time_lines

    def redo_part(self, request: RedoPart, report: Report, cancelled: Callable[[], bool]) -> Made:
        """A stretch of a finished song made again, the rest kept: a verse or a chorus that came out
        wrong, fixed without losing the rest. The words, style, tempo and key are the song's own."""
        started = time.perf_counter()
        seed = request.seed if request.seed is not None else secrets.randbelow(2**31)
        text = {"caption": request.caption, "lyrics": request.lyrics, "bpm": request.bpm, "key": request.key,
                "time_signature": request.time_signature, "language": request.language}
        made = self._make_music(text, request.length_seconds, seed, report, cancelled, instrumental=False,
                                output_file=request.output_file, request_id=request.request_id, repaint=request)
        if cancelled():
            Path(request.output_file).unlink(missing_ok=True)
            raise SongCancelled
        finished = time.perf_counter()
        # Judged line by line, not as a whole song: the app keeps the original take's times outside the
        # stretch and takes only these inside it (review, 2026-11-04: re-timed whole, two of three
        # redone takes lost every time).
        time_lines = partial(self._line_times, made, request.language, request.length_seconds, judge=believable_line_times)
        return {
            "output_file": request.output_file,
            "length_seconds": request.length_seconds,
            "seed": seed,
            "length_raised_from": None,
            "lines_beyond_length": 0,
            "seconds": {
                "writing": 0.0,
                "music": round(finished - started, 1),
                "decoding": round(made.get("time_costs", {}).get("dit_vae_decode_time_cost", 0.0), 1),
                "total": round(finished - started, 1),
            },
        }, time_lines

    def restyle(self, request: Restyle, report: Report, cancelled: Callable[[], bool]) -> Made:
        """The whole song made again in the person's style (ACE-Step's cover), its words, tempo, key and length
        kept: another take of the song, so the original stays. Timed whole, as a new song is."""
        started = time.perf_counter()
        seed = request.seed if request.seed is not None else secrets.randbelow(2**31)
        text = {"caption": request.caption, "lyrics": request.lyrics, "bpm": request.bpm, "key": request.key,
                "time_signature": request.time_signature, "language": request.language}
        made = self._make_music(text, request.length_seconds, seed, report, cancelled, instrumental=request.instrumental,
                                output_file=request.output_file, request_id=request.request_id, restyle=request)
        if cancelled():
            Path(request.output_file).unlink(missing_ok=True)
            raise SongCancelled
        finished = time.perf_counter()
        time_lines = None if request.instrumental else partial(self._line_times, made, request.language, request.length_seconds)
        return {
            "output_file": request.output_file,
            "length_seconds": request.length_seconds,
            "seed": seed,
            "length_raised_from": None,
            "lines_beyond_length": 0,
            "seconds": {
                "writing": 0.0,
                "music": round(finished - started, 1),
                "decoding": round(made.get("time_costs", {}).get("dit_vae_decode_time_cost", 0.0), 1),
                "total": round(finished - started, 1),
            },
        }, time_lines

    def fix_line(self, request: FixLine, cancelled: Callable[[], bool]):
        """Fix this line (line_fix.py): the take's line put back from its own singing elsewhere, each copy heard before
        it's judged. Returns its Outcome."""
        from .line_fix import FixCancelled, fix_line

        def hear(file: Path) -> list[dict[str, Any]] | None:
            return self.hearer.hear(str(file), request.lyrics, request.language).lines

        try:
            return fix_line(Path(request.source_file), Path(request.output_file), bpm=float(request.bpm or FALLBACK_BPM), index=request.line,
                            lines=request.lines, heard=request.heard, hear=hear, cancelled=cancelled,
                            scratch=Path(request.output_file).parent / f".fixing-{request.request_id}")
        except FixCancelled:
            raise SongCancelled from None

    def hear(self, request: Hear) -> Heard:
        """Which lines of a filed take were really sung (hearing.py): asked for by the app once the take is
        filed, run in an idle moment."""
        return self.hearer.hear(request.file, request.lyrics, request.language)

    def _line_times(self, made: dict[str, Any], language: str, length: float,
                    judge: Callable[[list[dict[str, Any]]], list[dict[str, Any]] | None] | None = None) -> list[dict[str, Any]] | None:
        """When each lyric line is sung, from where the sound model looked while singing it: ACE-Step's
        lyric timing, one more step of the sound model. None when it can't tell; the song is still whole."""
        try:
            timing = self.sound.get_lyric_timestamp(
                pred_latent=made["pred_latents"][:1], encoder_hidden_states=made["encoder_hidden_states"][:1],
                encoder_attention_mask=made["encoder_attention_mask"][:1], context_latents=made["context_latents"][:1],
                lyric_token_ids=made["lyric_token_idss"][:1], total_duration_seconds=float(length),
                vocal_language=language, inference_steps=SOUND_MODEL_STEPS, seed=42)
        except Exception as error:  # the timing is extra, never worth losing the song over
            log.warning("line_timing_failed %s: %s", type(error).__name__, error)
            return None
        if not timing.get("success"):
            log.warning("line_timing_failed %s", timing.get("error"))
            return None
        # Section names such as [Chorus] are lines of the lyrics too, but never sung.
        lines = [{"text": line.text, "start": round(line.start, 2), "end": round(line.end, 2)}
                 for line in timing["sentence_timestamps"] if line.text and not line.text.startswith("[")]
        return (judge or plausible_line_times)(lines)

    def _write_text(self, request: MakeSong, seed: int) -> dict[str, Any]:
        from acestep.inference import create_sample, format_sample

        # A surprise sings in the computer's language, not in the language its idea is written in.
        language = singing_language(request.idea, request.lyrics, request.fallback_language)
        if request.lyrics is None:
            idea = request.idea or SURPRISE_IDEAS[seed % len(SURPRISE_IDEAS)]
            refused = []
            for attempt in range(1, WRITING_ATTEMPTS + 1):
                started = time.perf_counter()
                with guarded_writing(self.text) as guard:  # a cap, and an end as soon as the lyrics loop (writing_guard.py)
                    result = create_sample(self.text, query=idea, instrumental=request.instrumental,
                                           vocal_language=language, temperature=TEXT_TEMPERATURE)
                problem = None if request.instrumental or not result.success else (
                    lyrics_problem(result.lyrics, language) or ("blocked_words" if holds_blocked_terms(result.lyrics, language) else None))
                # Each writing's time, for the release gate and a failure report's log: one ran 3 minutes to the text model's
                # limit and came back empty, a 259 s first song (2026-11-18; engine/check_writing.py).
                log.info("lyrics_written attempt=%d seconds=%.1f problem=%s looped=%s", attempt, time.perf_counter() - started, problem,
                         guard["looped"])
                if problem is None:
                    break
                log.warning("lyrics_rejected attempt=%d problem=%s", attempt, problem)
                refused.append((problem, result))
            else:
                # Every writing refused: the least bad is sung, not merely the last (song_text.refusal_rank).
                problem, result = min(refused, key=lambda writing: refusal_rank(writing[0], writing[1].lyrics))
                log.warning("lyrics_least_bad problem=%s of %d writings", problem, len(refused))
            lyrics = INSTRUMENTAL_LYRICS if request.instrumental else result.lyrics
            if result.success and not request.instrumental:
                # The filter's last word: lines still holding a blocked term are never sung (docs/features/lyrics.md).
                lyrics, removed = filtered(lyrics, language)
                if removed:
                    log.warning("lyrics_filtered lines=%d", removed)
                # Other faults still leave words to sing; none at all would be a silent song.
                if lyrics_problem(lyrics, language) == "empty":
                    raise SongFailed("text_failed", "the text model wrote no lyrics it could sing, twice")
                # The person's own words, so never filtered: after the filter, as their name may be any word.
                if request.name_line:
                    lyrics = with_name_line(lyrics, request.name_line)
        else:
            wanted = {"language": language, **({"duration": request.length_seconds} if request.length_seconds else {})}
            result = format_sample(self.text, caption=request.idea, lyrics=request.lyrics, user_metadata=wanted,
                                   temperature=TEXT_TEMPERATURE)
            lyrics = request.lyrics  # the user's own words, as they wrote them
        if not result.success:
            raise SongFailed("text_failed", result.error or result.status_message)
        return {
            "caption": result.caption,
            "lyrics": lyrics,
            "bpm": plausible_bpm(result.bpm),
            "key": result.keyscale,
            "time_signature": result.timesignature,
            "language": language,
            "length_seconds": result.duration,
        }

    def _make_music(self, text: dict[str, Any], length: float, seed: int, report: Report, cancelled: Callable[[], bool], *, instrumental: bool,
                    output_file: str, request_id: str, repaint: RedoPart | None = None,
                    restyle: Restyle | None = None) -> dict[str, Any]:
        """ACE-Step's extra outputs: its time costs, and what the lyric timing reads."""
        from acestep.inference import GenerationConfig, GenerationParams, generate_music

        # A stretch made again: told exactly which, with the repaint instruction, as ACE-Step's own app does
        # (left out, the model was told to make a whole song: review, 2026-11-04). ACE-Step also looks
        # beside the source for <name>.json, a repaint sidecar; the app's song record there is ignored.
        from acestep.constants import TASK_INSTRUCTIONS

        task = {}
        if restyle is not None:
            # The source's structure guides it and the new style leads; ACE-Step re-levels the new take as a song.
            task = {"task_type": "cover", "src_audio": restyle.source_file, "instruction": TASK_INSTRUCTIONS["cover"],
                    **RESTYLE_SETTINGS[restyle.strength]}
        if repaint is not None:
            # How hard the rest is held while the stretch is made again (ACE-Step's repaint modes): held at
            # every step, the new stretch follows the
            # song's beat (a power user measured the drums kept at 0.96 and 0.72 of the original's, against
            # 0.25 and 0.07 by ACE-Step's default, 2026-11-10); held for the
            # first step only, it's free to be a new idea, the rest still spliced back. ACE-Step would then
            # re-level the whole take, turning the kept parts down when the new stretch peaks higher (its
            # issue 1374): never on a redo.
            hold = {"keep_beat": {"repaint_mode": "conservative", "repaint_strength": 0.0},
                    "new_idea": {"repaint_mode": "balanced", "repaint_strength": 0.9}}[repaint.mode]
            task = {"task_type": "repaint", "src_audio": repaint.source_file, "repainting_start": repaint.start,
                    "repainting_end": repaint.end, "chunk_mask_mode": "explicit", "instruction": TASK_INSTRUCTIONS["repaint"],
                    **hold, "enable_normalization": False}
        params = GenerationParams(
            caption=text["caption"],
            lyrics=text["lyrics"],
            instrumental=instrumental,
            vocal_language=text["language"],
            bpm=text["bpm"],
            keyscale=text["key"] or "",
            timesignature=text["time_signature"] or "",
            duration=length,
            inference_steps=SOUND_MODEL_STEPS,
            seed=seed,
            thinking=False,
            use_cot_metas=False,
            use_cot_caption=False,
            use_cot_language=False,
            **task,
        )
        config = GenerationConfig(batch_size=1, use_random_seed=False, seeds=[seed], audio_format="flac")

        # ACE-Step's own scale, without its planner: from 0.5 the music, from 0.8 decoding it into sound,
        # at 0.99 done; the bar between is paced by this computer's last song (pace.py).
        pace = Pace(length, self.stage_rates, lambda fraction: report("progress", stage="music", fraction=round(fraction, 3)))

        # A cancel stops the take at ACE-Step's next mark, before the music or before decoding it, rather than after
        # the whole take: the person's press then waits a stretch, not a take (the best take first's brief, 2026-11-14).
        # ACE-Step also calls this from a thread of its own while the music is made, which a raise can't stop.
        making = threading.current_thread()

        def progress(value: float, desc: str | None = None) -> None:
            if cancelled() and threading.current_thread() is making:
                raise SongCancelled
            if value >= 0.99:
                pace.finish()
            elif value >= 0.8:
                pace.enter("decoding")
            elif value >= 0.5:
                pace.enter("music")

        output = Path(output_file)
        # Beside the output, so the finished file moves into place in one step.
        workspace = output.parent / f".making-{request_id}"
        try:
            with pace:
                result = generate_music(self.sound, self.text, params, config, save_dir=str(workspace), progress=progress)
            if not result.success:
                if cancelled():  # ACE-Step turns the cancel raised in progress into a failure of its own
                    raise SongCancelled
                raise SongFailed("music_failed", str(result.error))
            self.stage_rates.update({stage: seconds / length for stage, seconds in pace.took.items()})
            if repaint is not None:
                try:
                    match_redo_level(Path(repaint.source_file), Path(result.audios[0]["path"]), repaint.start, repaint.end)
                except Exception as error:  # a finish, as the fade is: never worth losing the redo over
                    log.warning("redo_level_match_failed %s: %s", type(error).__name__, error)
            try:
                fade_out_ending(Path(result.audios[0]["path"]))
            except Exception as error:  # the fade is a finish, never worth losing the song over (review, 2026-11-04)
                log.warning("song_fade_failed %s: %s", type(error).__name__, error)
            os.replace(result.audios[0]["path"], output)
        finally:
            shutil.rmtree(workspace, ignore_errors=True)  # a leftover is harmless, and the next song's name differs
        return result.extra_outputs


def believable_line_times(lines: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Every sung line, in order, with its time only where it's believable: on 12 songs (2026-11-04)
    most lines landed well, but a first line could swallow a 20-second intro, lines repeated word for
    word came back at 0-0 s, and some were squeezed under a second. Those keep their words with no
    time, so the app still matches each line to the lyrics in order."""
    shortest, longest = LINE_SECONDS
    checked, sung_until = [], 0.0
    for line in lines:
        believable = shortest <= line["end"] - line["start"] <= longest and line["start"] >= sung_until - LINE_OVERLAP_SECONDS
        checked.append(line if believable else {**line, "start": None, "end": None})
        if believable:
            sung_until = line["end"]
    return checked


def timing_verdict(lines: list[dict[str, Any]]) -> dict[str, int]:
    """Why each line was believed or not, counted: logged with every song, so a song left untimed says
    why (2026-11-12: 8 of 10 songs went untimed in one check, and nothing said so)."""
    shortest, longest = LINE_SECONDS
    counts = {"lines": len(lines), "believable": 0, "short": 0, "long": 0, "early": 0}
    sung_until = 0.0
    for line in lines:
        length = line["end"] - line["start"]
        reason = "short" if length < shortest else "long" if length > longest else \
            "early" if line["start"] < sung_until - LINE_OVERLAP_SECONDS else "believable"
        counts[reason] += 1
        if reason == "believable":
            sung_until = line["end"]
    return counts


def plausible_line_times(lines: list[dict[str, Any]]) -> list[dict[str, Any]] | None:
    """A whole song's lines, each believable or untimed (believable_line_times); a song where too few
    are believable gets no times at all, as a wrong line lit is worse than none."""
    checked = believable_line_times(lines)
    timed = [line for line in checked if line["start"] is not None]
    verdict = timing_verdict(lines)
    first = ", ".join(f'{line["start"]:.1f}-{line["end"]:.1f}' for line in lines[:4])
    if not lines or len(timed) < LINES_TIMED_AT_LEAST * len(lines):
        log.warning("line_timing_implausible %s first=[%s]", " ".join(f"{key}={value}" for key, value in verdict.items()), first)
        return None
    log.info("line_timing_believed %s", " ".join(f"{key}={value}" for key, value in verdict.items()))
    # Against Whisper's word times (2026-11-04) most starts were within half a second, but a first line
    # far longer than the song's usual one had begun in the intro, 8 s early: its start moves to where
    # a line of the usual length would begin. Only the first: a long line mid-song was a pair sung
    # twice, its extra length at its end, and moving its start made it worse (review, 2026-11-04).
    usual = sorted(line["end"] - line["start"] for line in timed)[len(timed) // 2]
    first = timed[0]
    if first["end"] - first["start"] > LONG_LINE_FACTOR * usual:
        first["start"] = round(first["end"] - USUAL_LINE_FACTOR * usual, 2)
    return checked


def length_for_words(length: float, lyrics: str) -> tuple[float, float | None, int]:
    """The words come first: a length too short for them is raised, in
    5-second steps, up to the longest song allowed; past that, the song says how many lines may not
    fit. Returns the length, what it was raised from (None when it wasn't), and the lines beyond it."""
    needed = seconds_needed(lyrics)
    if needed <= length:
        return length, None, 0
    raised = float(min(LONGEST_SONG_SECONDS, math.ceil(needed / 5) * 5))
    beyond = max(0, sung_lines(lyrics) - int(raised // SECONDS_PER_SUNG_LINE))
    return raised, (length if raised > length else None), beyond


def suggested_length(seconds: float | None) -> float:
    if not seconds or seconds <= 0:
        return DEFAULT_LENGTH_SECONDS
    shortest, longest = SUGGESTED_LENGTHS
    return float(min(max(seconds, shortest), longest))


def _sysctl(name: str) -> str:
    return subprocess.run(["sysctl", "-n", name], capture_output=True, text=True, check=True).stdout.strip()


def _empty_card_cache() -> None:
    try:
        import torch

        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    except Exception as error:
        log.warning("card_cache_not_emptied %s", error)
