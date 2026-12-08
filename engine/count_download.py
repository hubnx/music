"""Counts what setup downloads on each system, for app/src/shared/app-api.ts › DOWNLOAD_GIGABYTES: the
Python packages ACE-Step's lock lists for that system, and the models at the pinned revisions, less the
parts the engine leaves out. Run it again whenever ACE-Step's commit or a model revision changes. From
music/ (the lock comes from the archive the app carries, unpacked into local/count-download):

    UV_CACHE_DIR=local/uv-cache UV_PYTHON_INSTALL_DIR=local/python local/tools/uv run --no-project \\
      --python 3.12 --with packaging --with huggingface_hub python engine/count_download.py

Reads only: uv's export of the lock, Hugging Face's file lists, and the size of each package that the lock
doesn't record (PyTorch's own wheels and direct addresses), from the server's headers."""
import contextlib
import fnmatch
import io
import os
import shutil
import subprocess
import sys
import tarfile
import tomllib
import urllib.request
from pathlib import Path

from huggingface_hub import HfApi
from packaging.requirements import Requirement
from packaging.tags import Tag
from packaging.utils import parse_wheel_filename

ENGINE = Path(__file__).parent
MUSIC = ENGINE.parent
sys.path[:0] = [str(ENGINE)]
import fetch_ace_step  # noqa: E402
import install  # noqa: E402  (its fixes, which Linux setups apply before installing)
from music_engine.models import ACE_STEP_ORGANISATION, BIG_TEXT_MODEL, OPENAI_RECOGNISER_URL, PINNED, RECOGNISER_REPOS  # noqa: E402

PYTHON_TAGS = lambda version: ("py3", f"py{version}", *(f"cp3{minor}" for minor in range(2, int(version[1:]) + 1)))  # noqa: E731
# Each system as setup installs it (install.py › python_for_this_computer): Windows or Linux on an RTX 30
# series card or newer gets Python 3.11, a Mac with an Apple chip 3.12.
SYSTEMS = {
    "windows": ({"sys_platform": "win32", "platform_system": "Windows", "os_name": "nt", "platform_machine": "AMD64",
                 "python_version": "3.11", "python_full_version": "3.11.13", "implementation_name": "cpython",
                 "platform_python_implementation": "CPython", "extra": ""},
                [Tag(interpreter, abi, platform) for interpreter in PYTHON_TAGS("311") for abi in ("cp311", "abi3", "none")
                 for platform in ("win_amd64", "any")]),
    "mac": ({"sys_platform": "darwin", "platform_system": "Darwin", "os_name": "posix", "platform_machine": "arm64",
             "python_version": "3.12", "python_full_version": "3.12.11", "implementation_name": "cpython",
             "platform_python_implementation": "CPython", "extra": ""},
            [Tag(interpreter, abi, platform) for interpreter in PYTHON_TAGS("312") for abi in ("cp312", "abi3", "none")
             for platform in [*(f"macosx_{major}_0_arm64" for major in range(11, 27)),
                              *(f"macosx_{major}_0_universal2" for major in range(10, 27)),
                              "macosx_10_9_universal2", "macosx_10_13_universal2", "any"]]),
    "linux": ({"sys_platform": "linux", "platform_system": "Linux", "os_name": "posix", "platform_machine": "x86_64",
               "python_version": "3.11", "python_full_version": "3.11.13", "implementation_name": "cpython",
               "platform_python_implementation": "CPython", "extra": ""},
              [Tag(interpreter, abi, platform) for interpreter in PYTHON_TAGS("311") for abi in ("cp311", "abi3", "none")
               for platform in [*(f"manylinux_2_{minor}_x86_64" for minor in range(5, 40)), "manylinux2014_x86_64",
                                "manylinux2010_x86_64", "manylinux1_x86_64", "linux_x86_64", "any"]]),
}


def main() -> None:
    folder = MUSIC / "local" / "count-download"
    shutil.rmtree(folder, ignore_errors=True)
    with tarfile.open(fetch_ace_step.fetch(MUSIC / "local" / "ace-step")) as archive:
        archive.extractall(folder, filter="data")
    tree = next(folder.iterdir())
    try:
        for system, (environment, tags) in SYSTEMS.items():
            models = models_bytes(system)
            counted = tree
            if system == "linux":
                # Linux setups take ACE-Step's open fixes before installing, a uv.lock among them (install.py ›
                # fixes), so that lock is the one counted there (review, 2026-11-11).
                counted = folder / "linux-tree"
                shutil.copytree(tree, counted, symlinks=True)
                with contextlib.redirect_stdout(io.StringIO()):  # its progress lines are the app's
                    install.fixes(counted)
            packages, unknown = packages_bytes(counted, environment, tags)
            print(f"{system}: packages {packages / 1e9:.2f} GB + models {models / 1e9:.2f} GB = {(packages + models) / 1e9:.1f} GB"
                  + (f" (no wheel found, so not counted: {', '.join(unknown)})" if unknown else ""))
    finally:
        shutil.rmtree(folder, ignore_errors=True)


def models_bytes(system: str) -> int:
    """ACE-Step's models, less the part left out, plus the recognizer's weights for that system's kind of
    computer (music_engine/models.py › RECOGNISER_REPOS)."""
    api = HfApi()
    left_out = {f"{ACE_STEP_ORGANISATION}Ace-Step1.5": [f"{BIG_TEXT_MODEL}/*"]}
    recogniser = RECOGNISER_REPOS.get("apple" if system == "mac" else "nvidia")
    repos = [repo for repo in PINNED if repo.startswith(ACE_STEP_ORGANISATION)] + ([recogniser[0]] if recogniser else [])
    from_hub = sum(file.size or 0 for repo in repos
                   for file in api.model_info(repo, revision=PINNED[repo], files_metadata=True).siblings
                   if not any(fnmatch.fnmatch(file.rfilename, pattern) for pattern in left_out.get(repo, [])))
    return from_hub + (_size_from_server(OPENAI_RECOGNISER_URL) if system != "mac" else 0)


def packages_bytes(tree: Path, environment: dict, tags: list[Tag]) -> tuple[int, list[str]]:
    """Each locked package the system installs, by the size of the wheel it would get."""
    lock = tomllib.loads((tree / "uv.lock").read_text())
    versions: dict[str, list[dict]] = {}
    for package in lock["package"]:
        versions.setdefault(package["name"], []).append(package)
    uv = os.environ.get("UV", "uv")  # uv names itself in UV for what it runs
    exported = subprocess.run([uv, "export", "--frozen", "--no-hashes", "--format", "requirements-txt", "--no-header",
                               "--no-emit-project"], cwd=tree, capture_output=True, text=True, check=True).stdout
    total, unknown = 0, []
    for line in exported.splitlines():
        line = line.strip()
        if not line or line.startswith(("#", "-e", ".")):
            continue
        requirement = Requirement(line.split(" \\")[0])
        if requirement.marker and not requirement.marker.evaluate(environment):
            continue
        version = str(requirement.specifier).lstrip("=") or None
        wheel = next((wheel for package in versions.get(requirement.name.lower().replace("_", "-"), [])
                      if version is None or package["version"] == version
                      for wheel in package.get("wheels", []) if _fits(wheel["url"], tags)), None)
        if wheel is None:
            unknown.append(requirement.name)
            continue
        total += wheel.get("size") or _size_from_server(wheel["url"])
    return total, unknown


def _fits(url: str, tags: list[Tag]) -> bool:
    try:
        return any(tag in tags for tag in parse_wheel_filename(url.rsplit("/", 1)[-1].replace("%2B", "+"))[3])
    except ValueError:
        return False


def _size_from_server(url: str) -> int:
    """PyTorch's own wheels and direct addresses have no size in the lock."""
    with urllib.request.urlopen(urllib.request.Request(url, method="HEAD"), timeout=30) as response:
        return int(response.headers.get("Content-Length") or 0)


if __name__ == "__main__":
    main()
