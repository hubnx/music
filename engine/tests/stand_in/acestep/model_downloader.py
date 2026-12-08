"""A stand-in for ACE-Step's model downloader, laid out as the real one: the main model's parts are
folders beside each other, and a part counts only when it holds weights."""
from pathlib import Path

from ._stand_in import flag, record

MAIN_MODEL_REPO = "ACE-Step/Ace-Step1.5"
SUBMODEL_REGISTRY = {"acestep-5Hz-lm-0.6B": "ACE-Step/acestep-5Hz-lm-0.6B"}
# The parts the checks look for, which the engine may shorten (music_engine/models.py), and those the
# main model's repo holds, which stay.
MAIN_MODEL_COMPONENTS = ["acestep-v15-turbo", "vae", "Qwen3-Embedding-0.6B", "acestep-5Hz-lm-1.7B"]
REPO_PARTS = tuple(MAIN_MODEL_COMPONENTS)
WEIGHTS = "model.safetensors"


def check_main_model_exists(checkpoints_dir=None):
    return all((Path(checkpoints_dir) / part / WEIGHTS).exists() for part in MAIN_MODEL_COMPONENTS)


def check_model_exists(model_name, checkpoints_dir=None):
    return (Path(checkpoints_dir) / model_name / WEIGHTS).exists()


def _download_from_huggingface_internal(repo_id, local_dir, token=None):
    """Where the real downloader asks Hugging Face, by name looked up at the call, as the engine's renaming needs
    (music_engine/models.py › ACE_STEP_ORGANISATION); ModelScope, its other way, is asked by the same names."""
    record("hugging_face_download", repo_id=repo_id)


def ensure_main_model(checkpoints_dir):
    """ACE-Step's own downloader: every part, whatever the checks look for."""
    record("download", model="main")
    _download_from_huggingface_internal(MAIN_MODEL_REPO, checkpoints_dir)
    if flag("STAND_IN_FAIL_DOWNLOAD"):
        return False, "stand-in: no network"
    for part in REPO_PARTS:
        _write_weights(Path(checkpoints_dir) / part)
    return True, "ok"


def ensure_lm_model(model_name, checkpoints_dir):
    record("download", model=model_name)
    _download_from_huggingface_internal(SUBMODEL_REGISTRY.get(model_name, model_name), Path(checkpoints_dir) / model_name)
    _write_weights(Path(checkpoints_dir) / model_name)
    return True, "ok"


def _write_weights(folder: Path) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    (folder / WEIGHTS).write_text("weights")
