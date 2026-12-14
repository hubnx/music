"""The Linux packages on a rented graphics card on Modal, as a person gets them: the .deb installed by apt
on Ubuntu 24.04, opened on a virtual screen and driven by app/scripts/check-package.ts, which checks what
it carries, presses Set up (Python, ACE-Step's packages and the models, downloaded as on a person's
computer) and makes a song. Then the AppImage, opened to its first screen; a container can't mount it
(no FUSE), so it unpacks itself as it runs (docs/features/distribution.md › Linux).

From music/, after `cd app && pnpm build && pnpm package linux-x64`:
    UV_CACHE_DIR=local/uv-cache UV_PYTHON_INSTALL_DIR=local/python \\
      local/tools/uvx --python 3.12 --with 'cbor2<6' modal run engine/check_linux_app.py
Add --gpu L4 to try another card. What each step printed (steps/, and the end of each in summary.txt),
the app's logs, the screenshots and the song land in local/linux-check/<version>/, an earlier run of that
version moved aside under its date."""
import json
import os
import subprocess
import sys
from pathlib import Path

import modal

ENGINE = Path(__file__).parent
MUSIC = ENGINE.parent
sys.path[:0] = [str(ENGINE)]  # check_on_modal, beside this file
RELEASE = MUSIC / "local" / "release" / "linux-x64"  # pnpm package linux-x64 clears it first: one of each
BUNDLE = MUSIC / "local" / "linux-check" / "bundle"  # app/scripts/pack-package-check.sh's
NODE = "24.22.2"  # the Node the app's scripts run on, this Mac's
NODE_SHA256 = "48cc0e21e048790e54c0cf5749c2725005313d652651c40b7a21feb9697aaf75"  # nodejs.org's SHASUMS256.txt
HOME = Path("/root")
DATA = HOME / ".local" / "share" / "Songbrew"  # electron/linux-data-folder.ts
SONGS = HOME / "Music" / "hubnx Music"  # electron/paths.ts: the music folder by APP_NAME since 0.1.45
# Where the .deb puts the program: /opt/<INSTALLED_NAME>/<LINUX_COMMAND> (app/scripts/release-files.ts; the folder renamed
# in 0.1.45, the command kept). Both checks launch it; a stale path failed 0.1.48's first demo film (2026-12-01).
PROGRAM = "/opt/hubnx-music/songbrew"


def _one(pattern: str) -> Path:
    found = sorted(RELEASE.glob(pattern))
    if len(found) != 1:
        sys.exit(f"{RELEASE} holds {len(found)} {pattern}; run `cd app && pnpm build && pnpm package linux-x64` first")
    return found[0]


if modal.is_local():
    DEB, APPIMAGE = _one("*.deb"), _one("*.AppImage")
    VERSION = json.loads((MUSIC / "app" / "package.json").read_text())["version"]
    if VERSION not in DEB.name or VERSION not in APPIMAGE.name:
        sys.exit(f"the packages in {RELEASE} aren't version {VERSION}: package again")
    subprocess.run([str(MUSIC / "app" / "scripts" / "pack-package-check.sh"), str(BUNDLE)], check=True)
else:
    DEB = APPIMAGE = Path("/nonexistent")  # the machine's copies are where the image put them

def linux_machine(*more_packages: str) -> modal.Image:
    """Bare Ubuntu 24.04 with a virtual screen, Node and the packages to install, as this check and the demo
    video (engine/demo_video.py) use it; more_packages are what the video adds. The local files come last, as
    Modal builds nothing after them."""
    return (
        modal.Image.from_registry("ubuntu:24.04", add_python="3.12")
        .apt_install("curl", "ca-certificates", "xz-utils", "xvfb", "xauth", "fonts-dejavu-core", *more_packages)
        .run_commands(
            f"curl -fsSL https://nodejs.org/dist/v{NODE}/node-v{NODE}-linux-x64.tar.xz -o /tmp/node.tar.xz",
            f"echo '{NODE_SHA256}  /tmp/node.tar.xz' | sha256sum -c -",
            "tar -xJf /tmp/node.tar.xz -C /opt && rm /tmp/node.tar.xz",
            f"ln -s /opt/node-v{NODE}-linux-x64/bin/node /usr/local/bin/node",
        )
        .add_local_dir(BUNDLE, "/root/check")
        .add_local_file(DEB, "/root/packages/songbrew.deb")
        .add_local_file(APPIMAGE, "/root/packages/Songbrew.AppImage")
    )


app = modal.App("music-linux-check", image=linux_machine())


def run_step(*command: str, timeout: int = 600, **options) -> dict:
    try:
        done = subprocess.run(command, capture_output=True, text=True, timeout=timeout, **options)
        return {"command": " ".join(command), "code": done.returncode, "output": done.stdout + done.stderr}
    except subprocess.TimeoutExpired as error:
        return {"command": " ".join(command), "code": "timed out", "output": f"{error.stdout or ''}{error.stderr or ''}"}


def install_songbrew() -> dict:
    """The .deb installed as a person installs it: apt resolves the dependencies Ubuntu 24.04 renamed
    (libgtk-3-0t64 and others). Its program is then PROGRAM."""
    apt = {**os.environ, "DEBIAN_FRONTEND": "noninteractive"}
    return {"apt update": run_step("apt-get", "update", env=apt),
            "install the .deb": run_step("apt-get", "install", "-y", "/root/packages/songbrew.deb", env=apt)}


# Longer than every step's own limit together, so a slow setup ends in its step's output, not a lost run.
@app.function(gpu="A10G", cpu=4, memory=16 * 1024, timeout=120 * 60)
def check() -> dict:
    steps = {"card": run_step("nvidia-smi", "--query-gpu=name,memory.total,driver_version", "--format=csv,noheader")}
    steps |= install_songbrew()
    steps["installed"] = run_step("sh", "-c", f"dpkg -s songbrew | head -3; readlink -f /usr/bin/songbrew; ls -la {PROGRAM.rsplit('/', 1)[0]}/chrome-sandbox;"
                                          " cat /usr/share/applications/songbrew.desktop")
    screen = ["xvfb-run", "-a", "--server-args=-screen 0 1920x1080x24"]
    # What a launch that fails would hide: libraries the system lacks, and what the app prints as it starts
    # (still running after 20 s, `timeout` ends it with 124: it started).
    steps["libraries the app can't find"] = run_step("sh", "-c", f"ldd {PROGRAM} | grep 'not found' || echo none")
    steps["the app starts"] = run_step("timeout", "20", *screen, PROGRAM, "--no-sandbox", "--enable-logging=stderr", timeout=60)
    # pw:browser: Playwright prints the app's own output, so a failed launch says why.
    shown = {**os.environ, "DEBUG": "pw:browser"}
    steps["setup and a song, from the .deb"] = run_step(*screen, "node", "app/scripts/check-package.ts", "--program", PROGRAM,
                                                    cwd="/root/check", timeout=90 * 60, env=shown)
    # The mount holds the file without its permissions; a person marks it executable too.
    steps["the AppImage"] = run_step("sh", "-c", "cp /root/packages/Songbrew.AppImage /root/Songbrew.AppImage && chmod +x /root/Songbrew.AppImage")
    steps["the AppImage opens"] = run_step(*screen, "node", "app/scripts/check-package.ts", "--program", "/root/Songbrew.AppImage",
                                       cwd="/root/check", timeout=10 * 60, env={**shown, "APPIMAGE_EXTRACT_AND_RUN": "1"})
    steps["what setup left"] = run_step("sh", "-c", f"du -sh {DATA}; find {DATA} | awk '{{ print length, $0 }}' | sort -n | tail -1")
    steps["songs"] = run_step("ls", "-la", str(SONGS))
    files = {f"logs/{path.name}": path.read_bytes() for path in (DATA / "logs").glob("*") if path.is_file()}
    files |= {f"screens/{path.name}": path.read_bytes() for path in Path("/root/check/local/screens").glob("*.png")}
    files |= {f"songs/{path.name}": path.read_bytes() for path in SONGS.glob("*") if path.is_file()}
    return {"steps": steps, "files": files}


@app.local_entrypoint()
def main(gpu: str = "A10G"):
    import card_runs  # here only: the card's machine needs no copy of it
    import check_on_modal  # its fresh_folder, here only: the machine has no copy of it

    card_runs.allow("check_linux_app.py")

    result = check.with_options(gpu=gpu).remote()
    folder = check_on_modal.fresh_folder(MUSIC / "local" / "linux-check" / VERSION)
    summary = []
    for name, step in result["steps"].items():
        summary.append(f"## {name}: {step['code']}\n$ {step['command']}\n{step['output'][-6000:]}\n")
    (folder / "summary.txt").write_text("\n".join(summary))
    for number, (name, step) in enumerate(result["steps"].items(), start=1):
        (folder / "steps").mkdir(exist_ok=True)
        (folder / "steps" / f"{number:02d} {name}.txt").write_text(f"$ {step['command']}\nexit {step['code']}\n{step['output']}")
    for name, data in result["files"].items():
        (folder / name).parent.mkdir(parents=True, exist_ok=True)
        (folder / name).write_bytes(data)
    passed = all(result["steps"][name]["code"] == 0 for name in ("install the .deb", "setup and a song, from the .deb", "the AppImage opens"))
    print(("PASSED" if passed else "FAILED") + f": {folder / 'summary.txt'}")
    if not passed:
        sys.exit(1)
