"""Downloads the models once, at the revisions tested, reporting progress as it goes."""
import fnmatch
import logging
import os
import threading
from pathlib import Path
from typing import Callable

log = logging.getLogger("music_engine")
Report = Callable[..., None]

# The revisions every speed and listening test ran (both last changed 2026-02-03), so an upstream
# change reaches people only through an update of ours (Suno, for one, retired its models
# at once). ACE-Step's own downloader takes the latest.
PINNED = {
    "ACE-Music/Ace-Step1.5": "19671f406d603126926c1b7e2adc169acbcade22",
    "ACE-Music/acestep-5Hz-lm-0.6B": "148d8ea0225bdab342ee1ae3a354275ccd60ca80",
    "mlx-community/whisper-large-v3-turbo": "a4aaeec0636e6fef84abdcbe3544cb2bf7e9f6fb",
}
# Hugging Face renamed ACE-Step's organization to ACE-Music (seen 2026-11-30). ACE-Step's code still asks for the old
# name, which redirects only until someone claims it; then ACE-Step's own downloader, unpinned, would fetch their
# model and run its code (ACE-Step loads its models with trust_remote_code). So Hugging Face is always asked for the
# new name. ModelScope, which ACE-Step's code asks by the same names, still has the old one and not the new.
ACE_STEP_OLD_ORGANISATION, ACE_STEP_ORGANISATION = "ACE-Step/", "ACE-Music/"

# The speech recognizer that checks every take (hearing.py), Whisper large-v3-turbo, as each kind of
# computer runs it: the repo and the folder under the models' for it. A kind
# without one hears nothing; its takes stay unmarked.
RECOGNISER_REPOS = {
    "apple": ("mlx-community/whisper-large-v3-turbo", "whisper-large-v3-turbo-mlx"),
}
RECOGNISER_WEIGHTS = ("weights.safetensors", "model.safetensors")
# NVIDIA cards hear through openai-whisper, whose weights live only on OpenAI's servers; the fingerprint
# in the address is checked by the library as it downloads (Hugging Face's
# own copy, through its pipeline, raised false alarms on 3.7% of sung lines at five times the time).
OPENAI_RECOGNISER_URL = "https://openaipublic.azureedge.net/main/whisper/models/aff26ae408abcba5fbf8813c21e62b0941638c5f6eebfb145be0c9839262a19a/large-v3-turbo.pt"
OPENAI_RECOGNISER_FILE = "large-v3-turbo.pt"
# ACE-Step counts its 1.7B text model as part of the main model: its loader checks every part and, if
# one is missing, downloads the whole main model again, at its newest version. The engine uses the
# 0.6B (computer.py › TEXT_MODEL), so unless the 1.7B is the text model asked for (check_on_modal.py
# compares them), it's left out of the download and of that check: 3.8 GB less to fetch and keep.
# ACE-Step's own downloader, the fallback when Hugging Face can't be reached, still fetches it.
BIG_TEXT_MODEL = "acestep-5Hz-lm-1.7B"


def on_hugging_face(repo: str) -> str:
    """A repo's name as Hugging Face has it now (ACE_STEP_ORGANISATION)."""
    if repo.startswith(ACE_STEP_OLD_ORGANISATION):
        return ACE_STEP_ORGANISATION + repo.removeprefix(ACE_STEP_OLD_ORGANISATION)
    return repo


class ModelDownloadFailed(RuntimeError):
    pass


def download_missing_models(models_folder: Path, text_model: str, report: Report, computer_kind: str = "nvidia") -> list[str]:
    """Returns warning codes for the app: "models_unpinned" when Hugging Face couldn't be reached
    and ACE-Step's own downloader fetched the latest instead (from ModelScope where it's blocked).
    The recognizer's weights come too, for this kind of computer, with no such fallback."""
    from acestep import model_downloader
    from acestep.model_downloader import (MAIN_MODEL_REPO, SUBMODEL_REGISTRY, check_main_model_exists,
                                          check_model_exists, ensure_lm_model, ensure_main_model)

    left_out = [] if text_model == BIG_TEXT_MODEL else [BIG_TEXT_MODEL]
    # ACE-Step's own check, when the engine loads (acestep_engine.load_engine), reads this same list.
    for part in left_out:
        if part in model_downloader.MAIN_MODEL_COMPONENTS:
            model_downloader.MAIN_MODEL_COMPONENTS.remove(part)
    _ask_hugging_face_by_new_names(model_downloader)

    # Where ACE-Step looks: the main model's parts in the folder itself, a text model in its own. Each
    # entry: what to fetch, ACE-Step's own way when Hugging Face can't be reached (None: no other way),
    # and its size for the progress.
    missing: list[tuple[Callable[[], None], Callable[[], tuple[bool, str]] | None, Callable[[], int]]] = []

    def hub(repo: str, target: Path, ignored: list[str]) -> Callable[[], None]:
        def fetch() -> None:
            from huggingface_hub import snapshot_download

            snapshot_download(repo_id=repo, revision=PINNED[repo], local_dir=str(target), ignore_patterns=ignored or None)
        return fetch

    if not check_main_model_exists(models_folder):
        ignored = [f"{part}/*" for part in left_out]
        main = on_hugging_face(MAIN_MODEL_REPO)
        missing.append((hub(main, models_folder, ignored), lambda: ensure_main_model(models_folder),
                        lambda: _bytes_to_download([(main, ignored)])))
    if text_model in SUBMODEL_REGISTRY and not check_model_exists(text_model, models_folder):
        repo = on_hugging_face(SUBMODEL_REGISTRY[text_model])
        missing.append((hub(repo, models_folder / text_model, []), lambda: ensure_lm_model(text_model, models_folder),
                        lambda: _bytes_to_download([(repo, [])])))
    recogniser = RECOGNISER_REPOS.get(computer_kind)
    if recogniser and not recogniser_present(models_folder / recogniser[1]):
        missing.append((hub(recogniser[0], models_folder / recogniser[1], []), None, lambda: _bytes_to_download([(recogniser[0], [])])))
    if computer_kind == "nvidia" and not (models_folder / OPENAI_RECOGNISER_FILE).exists():
        def fetch_recogniser() -> None:
            import whisper

            whisper._download(OPENAI_RECOGNISER_URL, str(models_folder), in_memory=False)  # checks the fingerprint itself
        missing.append((fetch_recogniser, None, lambda: _bytes_at(OPENAI_RECOGNISER_URL)))
    if not missing:
        return []
    total = sum(size() for _, _, size in missing)
    finished = threading.Event()

    # ACE-Step's downloader reports only to its log, so progress is read from the bytes on disk.
    def watch() -> None:
        while not finished.wait(1.0):
            on_disk = _bytes_in(models_folder, left_out)
            fraction = round(min(on_disk / total, 0.99), 3) if total else None
            report("loading", stage="models", fraction=fraction, bytes=on_disk, total_bytes=total or None)

    threading.Thread(target=watch, name="model-download-progress", daemon=True).start()
    warnings = []
    try:
        for fetch, unpinned, _ in missing:
            try:
                fetch()
            except Exception as error:
                if unpinned is None:  # the recognizer: nothing else serves it
                    raise ModelDownloadFailed(f"{type(error).__name__}: {error}") from error
                log.warning("models_unpinned %s", error)
                ok, message = unpinned()
                if not ok:
                    raise ModelDownloadFailed(message) from error
                warnings.append("models_unpinned")
    finally:
        finished.set()
    return sorted(set(warnings))


def _ask_hugging_face_by_new_names(model_downloader) -> None:
    """ACE-Step's own downloader (the fallback above, and its check when the engine loads) asks Hugging Face by the
    old names; from here it asks by the new ones, and ModelScope still by the old (ACE_STEP_ORGANISATION). Read
    without a default, so an ACE-Step pin that renames this function fails loudly instead of fetching the old names."""
    ask = model_downloader._download_from_huggingface_internal
    if getattr(ask, "by_new_names", False):
        return

    def by_new_names(repo_id: str, *args, **options):
        return ask(on_hugging_face(repo_id), *args, **options)

    by_new_names.by_new_names = True
    model_downloader._download_from_huggingface_internal = by_new_names


def recogniser_present(folder: Path) -> bool:
    return any((folder / name).exists() for name in RECOGNISER_WEIGHTS)


def _bytes_at(url: str) -> int:
    """A file's size from the server's headers, or 0 when it can't be read (progress then shows bytes alone)."""
    import urllib.request

    try:
        with urllib.request.urlopen(urllib.request.Request(url, method="HEAD"), timeout=20) as response:
            return int(response.headers.get("Content-Length") or 0)
    except Exception as error:
        log.warning("model_size_unknown %s", error)
        return 0


def _bytes_to_download(repos: list[tuple[str, list[str]]]) -> int:
    """The total size on Hugging Face of each repo's files at its pinned revision, less those left out,
    or 0 when it can't be read: ACE-Step may fetch from ModelScope instead, and progress then shows
    bytes without a fraction."""
    try:
        from huggingface_hub import HfApi

        api = HfApi()
        return sum(file.size or 0 for repo, ignored in repos
                   for file in api.model_info(repo, revision=PINNED[repo], files_metadata=True).siblings
                   if not any(fnmatch.fnmatch(file.rfilename, pattern) for pattern in ignored))
    except Exception as error:
        log.warning("model_size_unknown %s", error)
        return 0


def _bytes_in(folder: Path, left_out: list[str]) -> int:
    """Bytes below folder, less the parts left out: those an earlier setup or ACE-Step's own
    downloader left there aren't part of this download's total, and would push progress past it."""
    total = 0
    for directory, folders, files in os.walk(folder):
        if Path(directory) == folder:
            folders[:] = [name for name in folders if name not in left_out]
        for name in files:
            try:
                total += os.path.getsize(os.path.join(directory, name))
            except FileNotFoundError:  # the downloader renames finished parts as it goes
                pass
    return total
