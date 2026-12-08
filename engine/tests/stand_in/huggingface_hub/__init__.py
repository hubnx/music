"""A stand-in for Hugging Face's library: snapshot_download writes each repo's files, less those its
ignore_patterns match, where the stand-in ACE-Step's checks look, after STAND_IN_DOWNLOAD_SECONDS if set; HfApi
reports their sizes."""
import os
import time
from fnmatch import fnmatch
from pathlib import Path
from types import SimpleNamespace

from acestep._stand_in import flag, record
from acestep.model_downloader import REPO_PARTS, WEIGHTS

FILE_SIZE = 1000
REPO_FILES = {
    # ACE-Step's, by the names Hugging Face has now (music_engine/models.py › ACE_STEP_ORGANISATION).
    "ACE-Music/Ace-Step1.5": [*(f"{part}/{WEIGHTS}" for part in REPO_PARTS), "config.json"],
    "ACE-Music/acestep-5Hz-lm-0.6B": [WEIGHTS, "config.json"],
    # The recognizer's weights (music_engine/hearing.py), for Macs and for NVIDIA cards.
    "mlx-community/whisper-large-v3-turbo": ["weights.safetensors", "config.json"],
    "openai/whisper-large-v3-turbo": [WEIGHTS, "config.json", "tokenizer.json"],
}


def snapshot_download(repo_id, revision=None, local_dir=None, ignore_patterns=None, **options):
    record("snapshot_download", repo_id=repo_id, revision=revision, ignore_patterns=ignore_patterns)
    if flag("STAND_IN_FAIL_HUB"):
        raise OSError("stand-in: Hugging Face unreachable")
    # Each repo takes this long, as a real download does, so a check can quit part-way through setup.
    time.sleep(float(os.environ.get("STAND_IN_DOWNLOAD_SECONDS", "0")))
    for name in _files(repo_id, ignore_patterns):
        path = Path(local_dir) / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("weights")


class HfApi:
    def model_info(self, repo_id, revision=None, files_metadata=False):
        return SimpleNamespace(siblings=[SimpleNamespace(rfilename=name, size=FILE_SIZE) for name in REPO_FILES[repo_id]])


def _files(repo_id, ignore_patterns):
    return [name for name in REPO_FILES[repo_id] if not any(fnmatch(name, pattern) for pattern in ignore_patterns or [])]
