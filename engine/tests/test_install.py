"""install.py's choice of computers (which it refuses, and with what error the app words), and the
ACE-Step code the app carries: fetched only as tested, unpacked where the engine looks."""
import hashlib
import importlib.util
import io
import json
import sys
import tarfile
from pathlib import Path

import pytest


def _load(name: str):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).parent.parent / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


install = _load("install")
fetch_ace_step = _load("fetch_ace_step")
COMMIT = "ca1e85fe9430179831e6bc6be790c332190a3866"


def _archive(folder: Path) -> Path:
    """A small archive laid out as GitHub's: everything under one top folder named after the commit."""
    archive = folder / "source.tar.gz"
    with tarfile.open(archive, "w:gz") as tar:
        top = tarfile.TarInfo(f"ACE-Step-1.5-{COMMIT}")
        top.type = tarfile.DIRTYPE
        tar.addfile(top)
        for name, text in {"pyproject.toml": "[project]\n", "acestep/__init__.py": ""}.items():
            member = tarfile.TarInfo(f"ACE-Step-1.5-{COMMIT}/{name}")
            member.size = len(text.encode())
            tar.addfile(member, io.BytesIO(text.encode()))
    return archive


@pytest.mark.parametrize("platform, capability, python", [("linux", 7.5, "3.12"), ("linux", 8.6, "3.11"), ("win32", 8.6, "3.11")])
def test_nvidia_cards_it_sets_up(monkeypatch, platform, capability, python):
    monkeypatch.setattr(sys, "platform", platform)
    monkeypatch.setattr(install, "driver_version", lambda: "580.95.05")
    monkeypatch.setattr(install, "compute_capability", lambda: capability)
    assert install.python_for_this_computer() == python


@pytest.mark.parametrize("platform, driver", [("linux", "525.60.13"), ("linux", "535.183.01"), ("win32", "527.41")])
def test_drivers_cuda_12_can_run_on_are_set_up(monkeypatch, platform, driver):
    """From CUDA 12.0's driver on, PyTorch's CUDA 12.8 may run: setup goes ahead, and the engine says if not."""
    monkeypatch.setattr(sys, "platform", platform)
    monkeypatch.setattr(install, "driver_version", lambda: driver)
    monkeypatch.setattr(install, "compute_capability", lambda: 8.6)
    assert install.python_for_this_computer() == "3.11"


@pytest.mark.parametrize("platform, driver, capability", [("linux", "470.256.02", 8.6), ("win32", "526.98", 8.6),
                                                          ("linux", "470.256.02", None)])
def test_a_driver_too_old_for_cuda_12_is_refused_before_any_download(monkeypatch, platform, driver, capability):
    """Told apart from no card, which an old driver that can't name the card (None) would otherwise read as."""
    monkeypatch.setattr(sys, "platform", platform)
    monkeypatch.setattr(install, "driver_version", lambda: driver)
    monkeypatch.setattr(install, "compute_capability", lambda: capability)
    with pytest.raises(install.OldNvidiaDriver) as refused:
        install.python_for_this_computer()
    assert refused.value.error == "nvidia_driver_unusable" and driver in str(refused.value)


def test_an_older_card_on_windows_is_refused_with_its_own_error(monkeypatch):
    """Without bfloat16 a card sings only with the fixes, untried on Windows: its songs would be silent."""
    monkeypatch.setattr(sys, "platform", "win32")
    monkeypatch.setattr(install, "driver_version", lambda: "580.97")
    monkeypatch.setattr(install, "compute_capability", lambda: 7.5)
    with pytest.raises(install.OlderNvidiaCard) as refused:
        install.python_for_this_computer()
    assert refused.value.error == "older_nvidia_card"


def test_no_card_is_refused_as_unsupported(monkeypatch):
    monkeypatch.setattr(sys, "platform", "win32")
    monkeypatch.setattr(install, "driver_version", lambda: None)
    monkeypatch.setattr(install, "compute_capability", lambda: None)
    with pytest.raises(install.Unsupported) as refused:
        install.python_for_this_computer()
    assert refused.value.error == "unsupported_computer"


def test_the_code_unpacks_into_the_folder_the_windows_check_ran(tmp_path, capsys):
    """The commit's first 7 characters, not GitHub's 40: Windows' path limit (install.py › code)."""
    tree = install.code(tmp_path / "data", _archive(tmp_path))
    assert tree == tmp_path / "data" / "ace-step" / "ACE-Step-1.5-ca1e85f"
    assert (tree / "pyproject.toml").read_text() == "[project]\n" and (tree / "acestep" / "__init__.py").exists()
    assert '"stage": "code"' in capsys.readouterr().out


def test_unpacked_code_is_kept(tmp_path, capsys):
    archive = _archive(tmp_path)
    tree = install.code(tmp_path / "data", archive)
    (tree / "pyproject.toml").write_text("kept")
    capsys.readouterr()
    assert install.code(tmp_path / "data", archive) == tree
    assert (tree / "pyproject.toml").read_text() == "kept" and capsys.readouterr().out == ""


def test_an_archive_that_isnt_the_one_tested_is_refused(tmp_path):
    """GitHub could change the bytes, or a download could be tampered with: the app would carry it."""
    with pytest.raises(RuntimeError, match="ACE_STEP_ARCHIVE_CHANGED"):
        fetch_ace_step.fetch(tmp_path / "out", url=_archive(tmp_path).as_uri(), sha256="0" * 64)
    assert not (tmp_path / "out").exists()


def test_the_archive_tested_is_fetched_once(tmp_path):
    source = _archive(tmp_path)
    sha256 = hashlib.sha256(source.read_bytes()).hexdigest()
    archive = fetch_ace_step.fetch(tmp_path / "out", url=source.as_uri(), sha256=sha256)
    assert archive.read_bytes() == source.read_bytes()
    # Present and checked: no download, so an address that can't be reached doesn't matter.
    assert fetch_ace_step.fetch(tmp_path / "out", url=(tmp_path / "gone").as_uri(), sha256=sha256) == archive


def test_a_missing_or_unreadable_archive_says_the_app_is_damaged(tmp_path):
    """Trying again can't bring back what antivirus removed; installing the app again can."""
    (tmp_path / "garbage.tar.gz").write_bytes(b"not an archive")
    for archive in (tmp_path / "gone.tar.gz", tmp_path / "garbage.tar.gz"):
        with pytest.raises(install.DamagedApp):
            install.code(tmp_path / "data", archive)


def test_setup_reports_a_damaged_app_with_its_own_error(tmp_path, capsys, monkeypatch):
    monkeypatch.setattr(install, "python_for_this_computer", lambda: "3.12")
    assert install.main(["--uv", "uv", "--code", str(tmp_path / "gone.tar.gz"), "--into", str(tmp_path / "data")]) == 2
    assert '"error": "app_damaged"' in capsys.readouterr().out


def test_setup_names_the_recogniser_it_installed(monkeypatch, tmp_path):
    """The app records it in engine.json: a copy set up before the recognizer came (0.1.14) runs setup
    again on its next open, for what it lacks."""
    ran = []
    monkeypatch.setattr(install.subprocess, "run", lambda command, **kwargs: ran.append(command))
    monkeypatch.setattr(sys, "platform", "darwin")
    assert install.recogniser_package("uv", tmp_path / "python", tmp_path) == install.MLX_WHISPER
    monkeypatch.setattr(sys, "platform", "win32")
    assert install.recogniser_package("uv", tmp_path / "python", tmp_path) == install.OPENAI_WHISPER
    assert [command[:3] for command in ran] == [["uv", "pip", "install"]] * 2


def test_a_copy_that_carries_its_packages_only_checks_the_computer(monkeypatch, tmp_path, capsys):
    """The Mac App Store's copy: nothing installed, its own Python and code named, the recognizer as on any Mac."""
    (tmp_path / "ace-step" / "acestep").mkdir(parents=True)
    monkeypatch.setattr(install, "python_for_this_computer", lambda: "3.12")
    monkeypatch.setattr(install, "packages", lambda *args: pytest.fail("a carried copy installs no packages"))
    assert install.main(["--carried", str(tmp_path / "ace-step"), "--into", str(tmp_path / "data")]) == 0
    event = json.loads(capsys.readouterr().out.strip().splitlines()[-1])
    assert event == {"event": "installed", "python": sys.executable, "ace_step": str(tmp_path / "ace-step"), "recogniser": install.MLX_WHISPER}


def test_a_carried_copy_on_a_computer_it_cant_run_on_refuses_as_any_does(monkeypatch, tmp_path, capsys):
    (tmp_path / "ace-step" / "acestep").mkdir(parents=True)
    monkeypatch.setattr(install, "python_for_this_computer", lambda: (_ for _ in ()).throw(install.Unsupported("an Intel Mac")))
    assert install.main(["--carried", str(tmp_path / "ace-step"), "--into", str(tmp_path / "data")]) == 2
    said = capsys.readouterr()
    assert json.loads(said.out.strip())["error"] == "unsupported_computer"
    # The log a report carries names the check that refused it, not only the code (2026-12-12's two reports).
    assert "setup stopped: unsupported_computer: an Intel Mac" in said.err


def test_a_carried_copy_missing_its_code_says_the_app_is_damaged(monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(install, "python_for_this_computer", lambda: "3.12")
    assert install.main(["--carried", str(tmp_path / "nowhere"), "--into", str(tmp_path / "data")]) == 2
    assert json.loads(capsys.readouterr().out.strip())["error"] == "app_damaged"


def test_a_folder_left_half_removed_is_replaced(tmp_path):
    """Removing the downloads can stop halfway, leaving the folder without its pyproject.toml; setup
    then couldn't put the new one in its place."""
    tree = tmp_path / "data" / "ace-step" / "ACE-Step-1.5-ca1e85f"
    (tree / ".venv").mkdir(parents=True)
    (tree / ".venv" / "left.txt").write_text("left")
    assert install.code(tmp_path / "data", _archive(tmp_path)) == tree
    assert (tree / "pyproject.toml").exists() and not (tree / ".venv").exists()


def test_a_stalled_download_waits_minutes_not_uvs_30_seconds(monkeypatch, tmp_path):
    """One stalled file on a slow connection failed a whole setup at uv's default (Remiqora's issue #80); a
    UV_HTTP_TIMEOUT the computer set for something else is replaced too, as every UV_ variable is."""
    monkeypatch.setenv("UV_HTTP_TIMEOUT", "5")
    environment = install._uv_environment(tmp_path)
    assert environment["UV_HTTP_TIMEOUT"] == install.UV_HTTP_TIMEOUT_SECONDS
    assert int(install.UV_HTTP_TIMEOUT_SECONDS) >= 300
