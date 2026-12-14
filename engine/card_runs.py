"""Every graphics-card run on Modal asks here first, from its local entrypoint (decided 2026-12-11;
docs/architecture.md › What it costs to run).

- A release run: the 8 GB gate plus any measurement that version needs, at its release (about $0.50–1). Allowed only
  for app/package.json's version once its release commit is made and before it is tagged, so a day-to-day run can't
  pass as one; one version's release runs stop at RELEASE_CAP_USD of declared cost (the rule's dollar and one retry).
- A launch blocker: a measurement that blocks a launch and can't wait for the next release, with its reason, from
  LAUNCH_BLOCKER_CAP_USD a month, and only while RELEASE_RESERVE_USD of the month's credit stays for the next release.
Everything else runs on the stand-in engine (engine/run-tests.sh) on GitHub's free runners. Why: 65 of November's 86
card runs were feature measurements on 11-17/18; they spent the whole free $30, and the release gate had to wait.

Each run says what it is and what it should cost before it starts, from music/:
    MUSIC_CARD_RUN=release MUSIC_CARD_RUN_COST=0.8 <uvx …> modal run engine/check_on_modal.py --memory-growth-check
    MUSIC_CARD_RUN=launch-blocker MUSIC_CARD_RUN_COST=1.5 MUSIC_CARD_RUN_WHY="…" <uvx …> modal run engine/…
Cost a run from its card's hourly price times its expected time (an L4 about $0.80 an hour, an A10G about $1.10).
Each allowed run is written to local/card-runs/ledger.csv, which the caps count. Run a script through its entrypoint,
never `modal run file.py::function`, which skips this; tests/test_card_runs.py fails on an entrypoint that doesn't ask.
"""
import csv
import json
import os
import subprocess
import sys
from datetime import datetime
from pathlib import Path

MUSIC = Path(__file__).resolve().parent.parent
LEDGER = MUSIC / "local" / "card-runs" / "ledger.csv"
FIELDS = ["at", "kind", "version", "cost_usd", "what", "why"]
KINDS = ("release", "launch-blocker")

FREE_CREDIT_USD = 30.0  # Modal's Starter plan, each month; past it the $0 limit disables the workspace mid-run
RELEASE_CAP_USD = 2.0
LAUNCH_BLOCKER_CAP_USD = 5.0
RELEASE_RESERVE_USD = 5.0


def refuse(event: str, reason: str) -> None:
    raise SystemExit(f"{event}: {reason}\n(engine/card_runs.py says when a card run may start)")


def decide(*, kind: str, cost: float, why: str, version: str, committed_version: str, tagged: bool,
           runs: list[dict], month: str, credit_left: float) -> None:
    """Refuses a card run the rule above doesn't allow; returns quietly when it may start."""
    if kind not in KINDS:
        refuse("CARD_RUN_NOT_DECLARED", f"MUSIC_CARD_RUN is {kind!r}, not one of {', '.join(KINDS)}. Day-to-day checks run "
               "on the stand-in engine, without a card")
    if not cost > 0:
        refuse("CARD_RUN_NOT_COSTED", "MUSIC_CARD_RUN_COST must say, in dollars, what this run should cost")
    if kind == "release":
        if committed_version != version:
            refuse("CARD_RUN_NO_RELEASE_COMMIT", f"app/package.json says {version}, its last commit {committed_version}: "
                   "a release run comes after the release commit")
        if tagged:
            refuse("CARD_RUN_VERSION_RELEASED", f"v{version} is tagged, so it is released; the next card run is the next "
                   "version's, or a launch blocker")
        spent = sum(float(run["cost_usd"]) for run in runs if run["kind"] == "release" and run["version"] == version)
        if spent + cost > RELEASE_CAP_USD:
            refuse("CARD_RUN_RELEASE_OVER", f"{version}'s release runs have declared ${spent:.2f}; ${cost:.2f} more passes "
                   f"${RELEASE_CAP_USD:.2f}. More needs the maintainer's yes")
        reserve = 0.0
    else:
        if not why:
            refuse("CARD_RUN_NO_REASON", "a launch blocker says, in MUSIC_CARD_RUN_WHY, which launch it blocks and why "
                   "it can't wait for the next release")
        spent = sum(float(run["cost_usd"]) for run in runs if run["kind"] == "launch-blocker" and run["at"].startswith(month))
        if spent + cost > LAUNCH_BLOCKER_CAP_USD:
            refuse("CARD_RUN_OVER_MONTHLY_CAP", f"launch blockers have declared ${spent:.2f} in {month}; ${cost:.2f} more "
                   f"passes ${LAUNCH_BLOCKER_CAP_USD:.2f}")
        reserve = RELEASE_RESERVE_USD
    if cost > credit_left - reserve:
        refuse("CARD_RUN_OVER_CREDIT", f"${credit_left:.2f} of this month's free credit is left; ${cost:.2f} would leave "
               f"less than ${reserve:.2f} for the next release run")


def credit_left() -> float:
    """This month's free credit not yet used, from Modal's own bill (read-only)."""
    summary = subprocess.run([sys.executable, "-m", "modal", "billing", "summary", "--json"],
                             capture_output=True, text=True, check=True)
    return FREE_CREDIT_USD - float(json.loads(summary.stdout)["metered_cost"])


def ledger() -> list[dict]:
    if not LEDGER.exists():
        return []
    with LEDGER.open(newline="") as file:
        return list(csv.DictReader(file))


def git(*arguments: str) -> str:
    return subprocess.run(["git", *arguments], cwd=MUSIC, capture_output=True, text=True, check=True).stdout


def allow(what: str) -> None:
    """Called first by every entrypoint that starts a card: refuses, or records the run and returns."""
    kind = os.environ.get("MUSIC_CARD_RUN", "")
    try:
        cost = float(os.environ.get("MUSIC_CARD_RUN_COST", "0"))
    except ValueError:
        cost = 0.0
    why = os.environ.get("MUSIC_CARD_RUN_WHY", "").strip()
    version = json.loads((MUSIC / "app" / "package.json").read_text())["version"]
    committed_version = json.loads(git("show", "HEAD:app/package.json"))["version"]
    now = datetime.now().astimezone()
    left = credit_left()
    decide(kind=kind, cost=cost, why=why, version=version, committed_version=committed_version,
           tagged=git("tag", "-l", f"v{version}").strip() != "", runs=ledger(), month=now.strftime("%Y-%m"), credit_left=left)
    LEDGER.parent.mkdir(parents=True, exist_ok=True)
    new = not LEDGER.exists()
    with LEDGER.open("a", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=FIELDS)
        if new:
            writer.writeheader()
        writer.writerow({"at": now.isoformat(timespec="seconds"), "kind": kind, "version": version, "cost_usd": f"{cost:.2f}",
                         "what": f"{what}: {' '.join(sys.argv[1:])}", "why": why})
    print(f"card run allowed: {kind}, {version}, ${cost:.2f} declared, ${left:.2f} of the month's credit left")
