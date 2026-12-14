"""Sets up the song engine's environment once: ACE-Step's code, from the archive the app carries
(fetch_ace_step.py), then its Python packages through uv. The app runs it on first open; by hand:

    uv run --no-project --python 3.12 engine/install.py --uv "$(command -v uv)" --code <archive> --into <folder>

Only Python's own library, so uv can run it anywhere before anything else is installed. Writes one
JSON object per line, as the engine does (music_engine/protocol.py):
    {"event": "installing", "stage": "code" | "fixes" | "packages", "fraction": 0.3 or null}
    {"event": "installed", "python": "<the engine's Python>", "ace_step": "<ACE-Step's folder>", "recogniser": "<its package>"}
    {"event": "failed", "error": "<code>", "message": "…"}
Safe to run again: finished steps are skipped, and a step cut short starts over.

The Mac App Store's copy carries its Python, its packages and ACE-Step's code (app/scripts/carried-python.ts), as
Apple refuses an app that downloads code: run by that Python with --carried <ACE-Step's folder>, this only checks
the computer, as for any Mac, and names what the copy carries. The models download as the engine starts."""
import argparse
import json
import os
import platform
import shutil
import subprocess
import sys
import tarfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

from music_engine.nvidia import compute_capability, driver_major, driver_version

# ACE-Step's open fixes for NVIDIA cards without bfloat16, such as the T4, where songs with lyrics came
# out silent (pull requests 1352 and 1353, built on the commit the app carries: fetch_ace_step.py).
# They change nothing on newer cards, and so far they're tried on Linux only.
FIXES = {
    "c751457800baeb159c7fa0d3a78fbde56626b31b": (
        "acestep/core/generation/handler/fp16_lyric_encoder.py",
        "acestep/core/generation/handler/init_service_loader.py",
    ),
    "b32ef70e091771cd6b4396783b7ab610a0e541d3": (
        "uv.lock",
        "acestep/third_parts/nano-vllm/pyproject.toml",
        "acestep/third_parts/nano-vllm/nanovllm/engine/model_runner.py",
        "acestep/third_parts/nano-vllm/nanovllm/layers/fp16_range.py",
        "acestep/third_parts/nano-vllm/nanovllm/layers/layernorm.py",
        "acestep/third_parts/nano-vllm/nanovllm/models/qwen3.py",
    ),
}
# By ACE-Step's organization's new name: the old one redirects only until someone claims it (fetch_ace_step.py).
FILE_URL = "https://raw.githubusercontent.com/ACE-Music/ACE-Step-1.5/{commit}/{path}"
FIXED_MARKER = ".music-fixes-applied"
# Cards from the RTX 30 series on (compute capability 8) have bfloat16; older ones sing only with
# FIXES, which are tried on Linux only, so on Windows they're refused until the fixes are tried there
# (review, 2026-11-03: an RTX 2070 would have made every song with lyrics silent).
BFLOAT16_FROM_CAPABILITY = 8
# FlashAttention 2 comes with Python 3.11 and needs compute capability 8 (RTX 30 series on); its
# engine calls it on any card, so older cards and Macs get 3.12, which leaves it out.
FLASH_ATTENTION_FROM_CAPABILITY = 8
# PyTorch's build is CUDA 12.8, and no CUDA 12 runs on a driver older than CUDA 12.0's (NVIDIA's minor
# version compatibility): refused before anything downloads. Drivers from these to 570, CUDA 12.8's own,
# may run it; where PyTorch can't, the engine says so (acestep_engine.py › read_computer).
CUDA_12_DRIVER_FROM = {"linux": 525, "win32": 527}


class Unsupported(RuntimeError):
    error = "unsupported_computer"


class OlderNvidiaCard(Unsupported):
    """A card without bfloat16 on Windows, where the fixes that let such cards sing are untried."""
    error = "older_nvidia_card"


class OldNvidiaDriver(Unsupported):
    """An NVIDIA card whose driver is too old for the engine: updating the driver helps, so it's told
    apart from no card (the engine's error of the same name, past this check)."""
    error = "nvidia_driver_unusable"


class DamagedApp(RuntimeError):
    """The app's own copy of ACE-Step's code is missing or unreadable, as when antivirus removed it:
    trying again can't help, and installing the app again can."""
    error = "app_damaged"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Sets up the music app's song engine")
    parser.add_argument("--uv", help="the uv program to install packages with")
    parser.add_argument("--code", type=Path, help="ACE-Step's code: the archive the app carries")
    parser.add_argument("--carried", type=Path, help="ACE-Step's code, unpacked in a copy that carries its packages")
    parser.add_argument("--into", required=True, type=Path, help="the app's folder for big files")
    args = parser.parse_args(argv)
    if not args.carried and not (args.uv and args.code):
        parser.error("--uv and --code, or --carried")
    into = args.into.resolve()
    into.mkdir(parents=True, exist_ok=True)
    if args.carried:
        return carried(args.carried.resolve())
    try:
        python_version = python_for_this_computer()
        tree = code(into, args.code.resolve())
        if sys.platform.startswith("linux"):  # an NVIDIA card, checked above
            fixes(tree)
        python = packages(args.uv, tree, into, python_version)
        recogniser = recogniser_package(args.uv, python, into)
    except (Unsupported, DamagedApp) as error:
        fail(error.error, str(error))
        return 2
    except (urllib.error.URLError, OSError, tarfile.TarError) as error:
        fail("download_failed", f"{type(error).__name__}: {error}")
        return 3
    except subprocess.CalledProcessError as error:
        fail("packages_failed", f"uv exited with {error.returncode}")
        return 4
    # The app records what was set up, so a copy set up by an older version runs this again for what it lacks.
    send("installed", python=str(python), ace_step=str(tree), recogniser=recogniser)
    return 0


def carried(tree: Path) -> int:
    """The Mac App Store's copy: the computer checked as for any Mac, then what it carries named, as installed."""
    try:
        python_for_this_computer()
        if not (tree / "acestep").is_dir():
            raise DamagedApp(f"the copy's ACE-Step code is missing from {tree}")
    except (Unsupported, DamagedApp) as error:
        fail(error.error, str(error))
        return 2
    send("installed", python=sys.executable, ace_step=str(tree), recogniser=MLX_WHISPER)
    return 0


def python_for_this_computer() -> str:
    if sys.platform == "darwin":
        if _sysctl("hw.optional.arm64") != "1":
            raise Unsupported("an Intel Mac; the engine needs an Apple chip (M1 or later)")
        if platform.machine() != "arm64":
            raise Unsupported("running under Rosetta; open the app without it")
        if int(platform.mac_ver()[0].split(".")[0]) < 14:
            raise Unsupported(f"macOS {platform.mac_ver()[0]}; the engine needs macOS 14 or later")
        return "3.12"
    driver = driver_version()
    capability = compute_capability()
    if capability is None:
        if driver is not None:
            raise OldNvidiaDriver(f"an NVIDIA card whose driver, {driver}, is too old to name it")
        raise Unsupported("no NVIDIA graphics card found")
    if driver is not None and driver_major(driver) < CUDA_12_DRIVER_FROM.get(sys.platform, 525):
        raise OldNvidiaDriver(f"NVIDIA driver {driver}; PyTorch's CUDA 12.8 needs 525 or later on Linux, 527 on Windows")
    if sys.platform == "win32" and capability < BFLOAT16_FROM_CAPABILITY:
        raise OlderNvidiaCard(f"an NVIDIA card of compute capability {capability}; on Windows the engine needs an RTX 30 series card or newer")
    return "3.11" if capability >= FLASH_ATTENTION_FROM_CAPABILITY else "3.12"


def code(into: Path, archive: Path) -> Path:
    """Unpacks the archive into a folder named after its commit, so a new commit lands beside the old
    one once setup runs for it (docs/features/first-run.md › Backlog). GitHub names the archive's top folder with
    all 40 characters of the commit; the folder takes its first 7, as the Windows check ran it,
    because every character counts towards Windows' 260-character limit on the deepest paths among
    the packages (.venv inside this folder)."""
    try:
        with tarfile.open(archive) as source:
            first = source.next()
            if first is None:
                raise tarfile.ReadError("the archive is empty")
            project, _, commit = first.name.partition("/")[0].rpartition("-")
            tree = into / "ace-step" / f"{project}-{commit[:7]}"
            if (tree / "pyproject.toml").exists():
                return tree
            send("installing", stage="code", fraction=None)
            partial = tree.with_name(tree.name + ".partial")
            shutil.rmtree(partial, ignore_errors=True)
            partial.mkdir(parents=True)
            for member in source.getmembers():
                # Everything sits under that top folder; drop it, as tar's --strip-components 1.
                member.name = member.name.partition("/")[2]
                if member.islnk():  # a hard link names its target by its path in the archive
                    member.linkname = member.linkname.partition("/")[2]
                if member.name:
                    source.extract(member, partial, filter="data")
    except (FileNotFoundError, tarfile.TarError) as error:
        raise DamagedApp(f"the app's copy of ACE-Step's code can't be read: {error}") from error
    if tree.exists():  # left without its pyproject.toml, as when removing the downloads stopped halfway
        shutil.rmtree(tree)
    partial.rename(tree)
    return tree


def fixes(tree: Path) -> None:
    if (tree / FIXED_MARKER).exists():
        return
    files = [(commit, path) for commit, paths in FIXES.items() for path in paths]
    for done, (commit, path) in enumerate(files):
        send("installing", stage="fixes", fraction=round(done / len(files), 2))
        with urllib.request.urlopen(FILE_URL.format(commit=commit, path=path), timeout=60) as response:
            (tree / path).write_bytes(response.read())
    (tree / FIXED_MARKER).write_text(json.dumps(FIXES, indent=2))


# The speech recognizer that checks every take (music_engine/hearing.py): mlx-whisper on Macs, openai-whisper
# on NVIDIA cards, each pinned.
MLX_WHISPER = "mlx-whisper==0.4.3"
OPENAI_WHISPER = "openai-whisper==20250625"


# uv gives up on a download that sends nothing for 30 seconds, and one stalled file of torch's few gigabytes then
# fails the whole setup on a slow connection (Remiqora's setup did exactly that: its issue #80, fixed 2026-11-30).
# The app's own `uv run` of this file sets the same (app/electron/song-engine.ts).
UV_HTTP_TIMEOUT_SECONDS = "300"


def _uv_environment(into: Path) -> dict[str, str]:
    # uv, its cache and Python stay in the app's folder, so removing it removes everything. Some
    # computers set uv and Python variables for other tools (Colab did, 2026-10-30): clear them.
    environment = {key: value for key, value in os.environ.items()
                   if not key.startswith("UV_") and key not in ("PYTHONPATH", "PYTHONHOME", "VIRTUAL_ENV")}
    environment.update(UV_CACHE_DIR=str(into / "uv-cache"), UV_PYTHON_INSTALL_DIR=str(into / "python"),
                       UV_PYTHON_PREFERENCE="only-managed", UV_HTTP_TIMEOUT=UV_HTTP_TIMEOUT_SECONDS)
    return environment


def recogniser_package(uv: str, python: Path, into: Path) -> str:
    """After ACE-Step's packages: the recognizer's for this computer. Returns the package installed."""
    package = MLX_WHISPER if sys.platform == "darwin" else OPENAI_WHISPER
    send("installing", stage="packages", fraction=None, seconds=0)
    subprocess.run([uv, "pip", "install", "--python", str(python), package], env=_uv_environment(into),
                   stdout=sys.stderr, check=True)
    return package


def packages(uv: str, tree: Path, into: Path, python_version: str) -> Path:
    environment = _uv_environment(into)
    started = time.monotonic()
    finished = threading.Event()

    def heartbeat() -> None:  # uv shows no overall fraction, so the app shows time passing instead
        while not finished.wait(2.0):
            send("installing", stage="packages", fraction=None, seconds=round(time.monotonic() - started))

    threading.Thread(target=heartbeat, name="packages-progress", daemon=True).start()
    try:
        # uv's own output goes to our standard error, the log; standard output stays for events.
        subprocess.run([uv, "sync", "--frozen", "--python", python_version], cwd=tree, env=environment,
                       stdout=sys.stderr, check=True)
    finally:
        finished.set()
    return tree / ".venv" / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")


def send(event: str, **fields) -> None:
    print(json.dumps({"event": event, **fields}), flush=True)


def fail(error: str, message: str) -> None:
    """Told to the app, and written to its install.log too, which a report carries: the app's own words name only the
    code, so two reports of a refused computer (2026-12-12) couldn't say which check refused it."""
    print(f"setup stopped: {error}: {message}", file=sys.stderr, flush=True)
    send("failed", error=error, message=message)


def _sysctl(name: str) -> str:
    return subprocess.run(["sysctl", "-n", name], capture_output=True, text=True).stdout.strip()


if __name__ == "__main__":
    sys.exit(main())
