import dataclasses
import os
import time
from dataclasses import dataclass
from pathlib import Path
from types import SimpleNamespace

from ._stand_in import LYRICS_MADE, flag, record

# Six seconds of chords, so an app built on the stand-in has something to play.
SAMPLE_SONG = Path(__file__).with_name("stand-in-song.flac")


@dataclass
class GenerationParams:
    caption: str = ""
    lyrics: str = ""
    instrumental: bool = False
    vocal_language: str = "unknown"
    bpm: int | None = None
    keyscale: str = ""
    timesignature: str = ""
    duration: float = -1.0
    inference_steps: int = 8
    seed: int = -1
    thinking: bool = True
    use_cot_metas: bool = True
    use_cot_caption: bool = True
    use_cot_language: bool = True
    task_type: str = "text2music"
    src_audio: str | None = None
    repainting_start: float = 0.0
    repainting_end: float = -1
    chunk_mask_mode: str = "auto"
    instruction: str = "Fill the audio semantic mask based on the given conditions:"
    repaint_mode: str = "balanced"
    repaint_strength: float = 0.5
    audio_cover_strength: float = 1.0
    cover_noise_strength: float = 0.0
    enable_normalization: bool = True


@dataclass
class GenerationConfig:
    batch_size: int = 2
    use_random_seed: bool = True
    seeds: list | None = None
    audio_format: str = "flac"


@dataclass
class SampleResult:
    caption: str = ""
    lyrics: str = ""
    bpm: int | None = None
    duration: float | None = None
    keyscale: str = ""
    language: str = ""
    timesignature: str = ""
    instrumental: bool = False
    status_message: str = ""
    success: bool = True
    error: str | None = None


_written = 0  # how many lyrics this process has written, for STAND_IN_BAD_FIRST_LYRICS


def create_sample(llm_handler, query, instrumental=False, vocal_language=None, temperature=0.85, **options):
    global _written
    # The length the text model would write to, as ACE-Step's own create_sample asks its handler (writing_guard.py caps it).
    record("create_sample", query=query, instrumental=instrumental, vocal_language=vocal_language,
           temperature=temperature, max_tokens=llm_handler._compute_max_new_tokens(target_duration=None, generation_phase="understand"))
    if flag("STAND_IN_FAIL_TEXT"):
        return SampleResult(success=False, error="stand-in: the text model failed")
    _written += 1
    lyrics = "[Verse]\nOn the open road\nWith the windows down\n[Chorus]\nSing it loud"
    # Lyrics given in full (the store screenshots give a real song's, for a song shown being made).
    lyrics = os.environ.get("STAND_IN_LYRICS") or lyrics
    if flag("STAND_IN_BAD_FIRST_LYRICS") and _written == 1:
        # Loops, as the text model's lyrics sometimes did: a line of words, as a line of sung sounds repeated isn't a loop
        # (song_text.lyrics_problem; one real one sang "See how the moon" 44 times, 2026-11-18).
        lyrics = "[Verse]\n" + "See how the moon\n" * 4
    if flag("STAND_IN_EMPTY_LYRICS"):
        lyrics = "[Verse]\n[Chorus]"
    # A line the lyrics filter takes out (music_engine/lyrics_filter.py): on the first try, or on every one.
    blocked = os.environ.get("STAND_IN_BLOCKED_LYRICS")
    if blocked == "always" or (blocked == "first" and _written == 1):
        lyrics = "[Verse]\nOn the open road\nDamn this fucking road\n[Chorus]\nSing it loud"
    suggested = os.environ.get("STAND_IN_SUGGESTED_SECONDS", "150")
    return SampleResult(caption=f"bright pop: {query}", lyrics="[Instrumental]" if instrumental else lyrics,
                        bpm=int(os.environ.get("STAND_IN_BPM", "120")), duration=float(suggested) if suggested else None,
                        keyscale="C Major", language=vocal_language or "en", timesignature="4", instrumental=instrumental)


def format_sample(llm_handler, caption, lyrics, user_metadata=None, temperature=0.85, **options):
    record("format_sample", caption=caption, lyrics=lyrics, user_metadata=user_metadata)
    # Changes the lyrics, so the tests can see the engine keeps the user's own.
    return SampleResult(caption=f"formatted: {caption}", lyrics=lyrics.upper(), bpm=90,
                        duration=(user_metadata or {}).get("duration", 170.0), keyscale="A minor", language="en",
                        timesignature="4")


def generate_music(dit_handler, llm_handler, params, config, save_dir=None, progress=None):
    record("generate_music", params=dataclasses.asdict(params), seeds=config.seeds, batch_size=config.batch_size)
    # ACE-Step's own marks: the music from 0.51, decoding from 0.8, done at 0.99; the time between them
    # spread as a real song's is (music/engine/music_engine/pace.py paces the bar over it).
    seconds = float(os.environ.get("STAND_IN_MUSIC_SECONDS", "0"))
    try:
        for value, share in ((0.51, 0.5), (0.8, 0.4), (0.99, 0.1)):
            if progress:
                progress(value, desc="stand-in")
            time.sleep(seconds * share)
    except Exception as error:  # as ACE-Step's generate_music does with what its progress raises: a failed take, not a raise
        return SimpleNamespace(success=False, error=f"stand-in: {type(error).__name__}", audios=[], extra_outputs={})
    if flag("STAND_IN_FAIL_MUSIC"):
        return SimpleNamespace(success=False, error="stand-in: the sound model failed", audios=[], extra_outputs={})
    # For the stand-in recognizers, which hear the songs made in order: only once the music is made, as a take called
    # off part-way (the best take first's, 2026-11-14) is never heard, and would shift every hearing after it.
    if not params.instrumental:
        LYRICS_MADE.append(params.lyrics)  # instrumentals are never heard
    Path(save_dir).mkdir(parents=True, exist_ok=True)
    song = Path(save_dir) / "song.flac"
    if flag("STAND_IN_FULL_LENGTH"):  # the sample looped to the length asked, as a real song is: for the player's checks
        import numpy as np
        import soundfile

        audio, rate = soundfile.read(SAMPLE_SONG, always_2d=True)
        soundfile.write(song, np.resize(audio, (int(params.duration * rate), audio.shape[1])), rate, format="FLAC")
    else:
        song.write_bytes(SAMPLE_SONG.read_bytes())
    # What the lyric timing reads; the stand-in's "tokens" are the lyrics themselves.
    alignment = {name: [params.lyrics] for name in ("pred_latents", "encoder_hidden_states", "encoder_attention_mask",
                                                    "context_latents", "lyric_token_idss")}
    return SimpleNamespace(success=True, error=None, audios=[{"path": str(song)}],
                           extra_outputs={"time_costs": {"dit_vae_decode_time_cost": 0.5}, **alignment})
