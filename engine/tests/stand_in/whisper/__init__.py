"""A stand-in for openai-whisper, the NVIDIA path: load_model gives a model whose transcribe answers as
the stand-in mlx_whisper does (the lyrics of the song made last, a line left out on request)."""
from acestep._stand_in import flag, record
from mlx_whisper import LYRICS_MADE, transcript_of


class _Model:
    def transcribe(self, audio, language=None, word_timestamps=True, condition_on_previous_text=False, **options):
        record("transcribe", backend="whisper", language=language, seconds=round(len(audio) / 16000, 1), **_torch_defaults())
        if flag("STAND_IN_FAIL_HEARING"):
            raise RuntimeError("stand-in: no recognizer")
        return transcript_of(LYRICS_MADE.pop(0) if LYRICS_MADE else "")


def _download(url, root, in_memory):
    """openai-whisper's own downloader, as models.py calls it: the file named by the address, in root."""
    from pathlib import Path

    record("download_recogniser", url=url, root=root)
    if flag("STAND_IN_FAIL_OPENAI"):
        raise OSError("stand-in: OpenAI's servers unreachable")
    target = Path(root) / url.rsplit("/", 1)[-1]
    target.write_text("weights")
    return str(target)


def _torch_defaults():
    """What torch would make a new tensor as: the real Whisper builds its weights and window so."""
    import torch

    return {"dtype": torch.get_default_dtype(), "device": torch.get_default_device()}


def load_model(name, download_root=None, **options):
    record("load_model", model=name, download_root=download_root, **_torch_defaults())
    return _Model()
