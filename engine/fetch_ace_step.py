"""Puts ACE-Step's code, at the commit the engine runs, into a folder, checked against its SHA-256: the
app carries it (app/scripts/package.ts) and install.py unpacks it on the person's computer, as the
engine checks do (check_on_modal.py, windows/2-setup.ps1). Carried rather than downloaded at setup,
so no setup depends on GitHub's copy, which could change its bytes or be taken down.

    python3 engine/fetch_ace_step.py <folder>        prints the archive's path

Only Python's own library, so any Python 3.9 or later runs it."""
import hashlib
import json
import sys
import urllib.request
from pathlib import Path

# ACE-Step 1.5 main of 2026-08-29, the code the speed tests ran, and the
# SHA-256 of GitHub's archive of it as fetched on 2026-11-03. Kept in ace-step.json, which
# app/scripts/check-package.ts reads too, to check what a package carries.
PIN = json.loads(Path(__file__).with_name("ace-step.json").read_text())
COMMIT, SHA256 = PIN["commit"], PIN["sha256"]
# GitHub renamed ace-step to ACE-Music (seen 2026-11-30); the old name redirects only until someone claims it.
URL = f"https://github.com/ACE-Music/ACE-Step-1.5/archive/{COMMIT}.tar.gz"
ARCHIVE_NAME = "ace-step.tar.gz"


def fetch(folder: Path, url: str = URL, sha256: str = SHA256) -> Path:
    """The archive in folder, downloaded only when it's missing or isn't the one tested."""
    archive = folder / ARCHIVE_NAME
    if archive.exists() and hashlib.sha256(archive.read_bytes()).hexdigest() == sha256:
        return archive
    with urllib.request.urlopen(url, timeout=60) as response:
        data = response.read()
    actual = hashlib.sha256(data).hexdigest()
    if actual != sha256:
        raise RuntimeError(f"ACE_STEP_ARCHIVE_CHANGED: {url} has SHA-256 {actual}, not the {sha256} tested")
    folder.mkdir(parents=True, exist_ok=True)
    partial = archive.with_name(archive.name + ".partial")
    partial.write_bytes(data)
    partial.replace(archive)
    return archive


if __name__ == "__main__":
    print(fetch(Path(sys.argv[1]).resolve()))
