"""What nvidia-smi, which comes with NVIDIA's driver, says of the card. Python's own library only, so
install.py can ask before anything is installed (install.py › python_for_this_computer) and the engine
after (acestep_engine.py › read_computer)."""
import subprocess


def _query(field: str) -> list[str] | None:
    try:
        output = subprocess.run(["nvidia-smi", f"--query-gpu={field}", "--format=csv,noheader"],
                                capture_output=True, text=True, check=True, timeout=30).stdout
    except (OSError, subprocess.SubprocessError):
        return None
    return [line.strip() for line in output.splitlines() if line.strip()] or None


def driver_version() -> str | None:
    """"610.57.04" on Linux, "596.86" on Windows; None without NVIDIA's driver."""
    values = _query("driver_version")
    return values[0] if values else None


def driver_major(version: str) -> int:
    return int(version.split(".")[0])


def compute_capability() -> float | None:
    """The newest card's (8.6 for an RTX 3080); None without a card, or where the driver is too old to
    name it (nvidia-smi gained the field around driver 510)."""
    values = _query("compute_cap")
    try:
        return max(float(value) for value in values) if values else None
    except ValueError:
        return None
