"""Which lines of a take were really sung: the take heard by a speech recognizer on this computer,
Whisper large-v3-turbo (measured: the smaller sizes raise false alarms on 5–9% of
sung lines), and its words matched to the lyrics (lyrics_heard.py). Macs hear through mlx-whisper,
NVIDIA cards through openai-whisper; the weights come with the models at setup (models.py). The app
asks for it once a take is filed, and it runs in an idle moment (__main__.serve), never between the
song and the person."""
from __future__ import annotations

import logging
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterator

from .lyrics_heard import heard_words, lines_heard, sung_lines, tokens, visits
from .song_text import vocables_only

log = logging.getLogger("music_engine")

RECOGNISER = "large-v3-turbo"
# mlx-community's copy of the same weights, for Macs (models.py downloads it there).
MLX_WEIGHTS_FOLDER = "whisper-large-v3-turbo-mlx"
SAMPLE_RATE = 16_000  # what Whisper hears
# A hearing that misses more than this share of the checkable lines is taken as a hearing that failed (a song in
# two languages heard in one, singing buried in the music), not as lines skipped: the research's worst real
# take skipped 38% of its lines. It then marks nothing, as one never heard.
UNHEARD_AT_MOST = 0.5
# A card at least this big keeps the recognizer loaded between hearings; a smaller one lets it go after each. At 12 GB,
# kept beside the sound model (which stays on cards from 12 GB), it left 80 MB of a 12 GB card free, less than
# Windows' own display takes; at 8 GB it failed the second song (check_memory.py, an L4, 2026-11-17).
KEEP_RECOGNISER_FROM_GB = 16
# A take where fewer than this share of the lyrics' sung words were heard in order on their lines, PHRASE_WORDS or more in a
# row (matched_share), has little or no singing: the best take first makes it again (app/src/best-take.ts › voiceless).
# Only believable words count (2026-11-18): on takes with no singing Whisper wrote enough made-up words to
# pass a raw count on 45 of 80 hearings, and its stray hits on common lyric words ("you", "the") one at a time let one
# silent hearing in 120 match 6.5% of the words; in runs of 3, silent hearings reached at most 0.017, sung ones at least
# 0.330, other languages 0.233, the 99 known-good takes 0.101. "Over half the lines unheard"
# fired on 7 of the 99 (7.1%), songs heard in another language or a voice under the music among them.
MATCHED_AT_LEAST = 0.05
PHRASE_WORDS = 3
# How the recognizer decodes (openai-whisper's and mlx-whisper's transcribe take the same names). Each half minute is heard
# afresh (condition_on_previous_text off): carried over, Whisper can loop a line into the next window, which would read
# as a line sung twice (check_lyrics_sung.py). One place, so engine/check_hearing_repeatable.py can weigh other decodings.
TRANSCRIBE_OPTIONS: dict[str, Any] = {"word_timestamps": True, "condition_on_previous_text": False}


@dataclass(frozen=True)
class Heard:
    """A take's hearing: each sung line with how many times the take sang it, or None when its lines can't be
    marked (the song still whole, unmarked). mostly_unheard: the recognizer heard under half the checkable lines, so
    none are marked. little_singing: it heard almost none of the lyrics' words (MATCHED_AT_LEAST), a take with no
    voice (ACE-Step's issue 1260) or one buried in the music, which the app's best take first makes again. unmarked:
    when mostly unheard, its lines as heard all the same, to light the ones heard and mark none (2026-11-18:
    a take the hearing couldn't follow lit nothing where the engine's timing was missing, 15-25% of songs)."""
    lines: list[dict[str, Any]] | None
    mostly_unheard: bool = False
    little_singing: bool = False
    unmarked: list[dict[str, Any]] | None = None


def matched_share(lyrics: str, transcript: dict[str, Any], *, in_runs_of: int = 1) -> float | None:
    """The share of the lyrics' sung words the recognizer heard in order on their lines (lyrics_heard.visits); None for
    no lyrics. in_runs_of: count only words heard that many or more in a row on a line, the sharper measure weighed
    for the no-singing guard (2026-11-18: made-up words hit common lyric words one at a time)."""
    lines = [tokens(text) for text in sung_lines(lyrics)]
    written = sum(len(line) for line in lines)
    found = visits(lines, heard_words(transcript))
    return sum(visit.matched for visit in found if visit.matched >= in_runs_of) / written if written else None


def little_singing(lyrics: str, transcript: dict[str, Any]) -> bool:
    share = matched_share(lyrics, transcript, in_runs_of=PHRASE_WORDS)
    return share is not None and share < MATCHED_AT_LEAST


class Hearer:
    """The recognizer, loaded on first use and kept."""

    def __init__(self, models_folder: Path, computer_kind: str, *, keep_loaded: bool):
        """keep_loaded False: the recognizer leaves the card after each hearing, on a card too small to hold it beside
        the sound model (KEEP_RECOGNISER_FROM_GB). It loads again for the next hearing, a few seconds."""
        self.models_folder = models_folder
        self.kind = computer_kind
        self.keep_loaded = keep_loaded
        self.model: Any = None

    def preload(self) -> None:
        """The recognizer's code and its native libraries loaded now, its weights not: called before the engine's
        request reader blocks on its input, as a native library first loaded while that read blocks can wait for it
        forever on Windows (__main__.py, 2026-11-18); a small card then reloads only the weights after each hearing."""
        try:
            if self.kind == "apple":
                import mlx_whisper  # noqa: F401
            else:
                import whisper  # noqa: F401
        except Exception as error:  # loaded at the first hearing instead, as before
            log.warning("recogniser_preload_failed %s: %s", type(error).__name__, error)

    def hear(self, file: str, lyrics: str, language: str) -> Heard:
        """Each sung line of the lyrics, with how many times the take sang it (Heard)."""
        try:
            heard, transcript = self.listen(file, lyrics, language)
        except Exception as error:  # the check is extra, never worth a failure the person sees
            log.warning("hearing_failed %s: %s", type(error).__name__, error, exc_info=True)
            return Heard(None)
        finally:
            if not self.keep_loaded:
                self._release()
        return judged(heard, transcript, lyrics, language)

    def listen(self, file: str, lyrics: str, language: str) -> tuple[list[dict[str, Any]], dict[str, Any]]:
        """Every sung line's count and passes as heard, before the guard (judged), and the recognizer's transcript."""
        with plain_torch_defaults():
            audio = mono_16k(Path(file))
            transcript = self._transcribe(audio, language)
        return lines_heard(lyrics, transcript), transcript

    def _transcribe(self, audio: Any, language: str) -> dict[str, Any]:
        if self.kind == "apple":
            import mlx_whisper

            return mlx_whisper.transcribe(audio, path_or_hf_repo=str(self.models_folder / MLX_WEIGHTS_FOLDER), language=language,
                                          **TRANSCRIBE_OPTIONS)
        import whisper

        if self.model is None:
            if not self.keep_loaded:
                self._release()  # what the sound model's last song left cached, handed back before the recognizer loads
            self.model = whisper.load_model(RECOGNISER, download_root=str(self.models_folder))
        return self.model.transcribe(audio, language=language, **TRANSCRIBE_OPTIONS)

    def _release(self) -> None:
        """The recognizer off the card, its memory handed back for the next song."""
        import gc

        import torch

        self.model = None
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()


def judged(heard: list[dict[str, Any]], transcript: dict[str, Any], lyrics: str, language: str) -> Heard:
    """A hearing's lines, unless it missed most lines with words, and whether it heard almost no words."""
    little = little_singing(lyrics, transcript)
    # Every line's count, before the guard below drops them all: what a report's log and the card checks compare
    # (engine/check_hearing_by_card.py: 8 GB takes heard by 8 GB's hearing and 16 GB's).
    log.info("hearing_lines sung=%s", ",".join(str(line["sung"]) for line in heard))
    # The recognizer rarely writes vocables down, but any passes it did hear still give the line its timing.
    lines = [{**line, "checkable": not vocables_only(line["text"])} for line in heard]
    checkable = [line for line in lines if line["checkable"]]
    unheard = sum(1 for line in checkable if line["sung"] == 0)
    if unheard > UNHEARD_AT_MOST * len(checkable):
        log.warning("hearing_unreliable unheard=%d of %d language=%s little_singing=%s", unheard, len(checkable), language, little)
        return Heard(None, mostly_unheard=True, little_singing=little, unmarked=lines)
    return Heard(lines, little_singing=little)


@contextmanager
def plain_torch_defaults() -> Iterator[None]:
    """Torch's own defaults, float32 on the processor, while Whisper loads and hears, then whatever was set
    before. ACE-Step's language model (nano-vllm's model_runner) sets them to bfloat16 on the card and sets them
    back only once its warm-up succeeds; when the warm-up fails it leaves them, and Whisper then built its
    weights and its spectrogram's window in bfloat16 against float32 sound: every take on an NVIDIA card failed
    with "expected scalar type Float but found BFloat16" (the demo video's run on Linux, 2026-11-12)."""
    import torch

    dtype, device = torch.get_default_dtype(), torch.get_default_device()
    torch.set_default_dtype(torch.float32)
    # None, not "cpu": torch's own default, as "cpu" set would leave a hook on every later torch call (review, 2026-11-12).
    torch.set_default_device(None)
    try:
        yield
    finally:
        torch.set_default_dtype(dtype)
        torch.set_default_device(None if str(device) == "cpu" else device)


def mono_16k(file: Path) -> Any:
    """The take as the recognizer hears it: one channel at 16 kHz, decoded here (no ffmpeg on Windows)."""
    import soundfile
    import torch
    import torchaudio

    samples, rate = soundfile.read(str(file), dtype="float32", always_2d=True)
    mono = torch.from_numpy(samples.mean(axis=1))
    if rate != SAMPLE_RATE:
        mono = torchaudio.functional.resample(mono, rate, SAMPLE_RATE)
    return mono.numpy() if hasattr(mono, "numpy") else mono
