"""A graphics-card run starts only at a version's release or for a launch blocker within its monthly cap
(engine/card_runs.py): a stray measurement can't spend the free credit the release runs need."""
import ast
from pathlib import Path

import pytest

import card_runs

ENGINE = Path(card_runs.__file__).parent
RELEASE = dict(kind="release", cost=0.8, why="", version="0.1.52", committed_version="0.1.52", tagged=False, runs=[],
               month="2026-12", credit_left=27.5)


def refused(**changes) -> str:
    with pytest.raises(SystemExit) as refusal:
        card_runs.decide(**{**RELEASE, **changes})
    return str(refusal.value)


def run(kind: str, cost: float, version: str = "0.1.52", at: str = "2026-12-11T12:00:00-08:00") -> dict:
    return {"at": at, "kind": kind, "version": version, "cost_usd": f"{cost:.2f}", "what": "", "why": ""}


def test_every_entrypoint_that_starts_a_card_asks_first():
    """`modal run engine/<file>.py` starts at its local entrypoint; each one calls card_runs.allow."""
    makers = [path for path in sorted(ENGINE.glob("*.py")) if "modal.App(" in path.read_text()]
    assert len(makers) >= 6, makers
    for path in makers:
        tree = ast.parse(path.read_text())
        entrypoints = [node for node in ast.walk(tree) if isinstance(node, ast.FunctionDef)
                       and any("local_entrypoint" in ast.unparse(decorator) for decorator in node.decorator_list)]
        assert entrypoints, f"{path.name} makes a Modal app with no entrypoint"
        for entrypoint in entrypoints:
            assert "card_runs.allow(" in ast.unparse(entrypoint), f"{path.name}'s {entrypoint.name} starts a card unasked"


def test_a_release_run_of_the_committed_untagged_version_may_start():
    card_runs.decide(**RELEASE)


def test_a_run_that_doesnt_say_what_it_is_or_costs_is_refused():
    assert refused(kind="").startswith("CARD_RUN_NOT_DECLARED")
    assert refused(kind="measurement").startswith("CARD_RUN_NOT_DECLARED")
    assert refused(cost=0).startswith("CARD_RUN_NOT_COSTED")


def test_a_day_to_day_run_cant_pass_as_a_release():
    # Between releases package.json holds the last released version: it is tagged.
    assert refused(tagged=True).startswith("CARD_RUN_VERSION_RELEASED")
    # A version bumped but not committed is not a release yet.
    assert refused(committed_version="0.1.51").startswith("CARD_RUN_NO_RELEASE_COMMIT")


def test_one_versions_release_runs_stop_at_their_cap():
    card_runs.decide(**{**RELEASE, "runs": [run("release", 1.0)], "cost": 1.0})
    assert refused(runs=[run("release", 1.0), run("release", 0.9, version="0.1.51")], cost=1.1).startswith("CARD_RUN_RELEASE_OVER")


def test_a_launch_blocker_needs_its_reason_and_stays_in_the_months_cap():
    blocker = dict(kind="launch-blocker", why="the Show HN needs the 8 GB number")
    card_runs.decide(**{**RELEASE, **blocker, "cost": 2.0, "runs": [run("launch-blocker", 3.0, at="2026-11-30T12:00:00-08:00")]})
    assert refused(kind="launch-blocker", cost=1.0).startswith("CARD_RUN_NO_REASON")
    assert refused(**blocker, cost=2.5, runs=[run("launch-blocker", 3.0)]).startswith("CARD_RUN_OVER_MONTHLY_CAP")


def test_a_launch_blocker_leaves_the_next_release_its_credit():
    assert refused(kind="launch-blocker", why="a launch waits on it", cost=1.0, credit_left=5.5).startswith("CARD_RUN_OVER_CREDIT")
    assert refused(cost=1.0, credit_left=0.5).startswith("CARD_RUN_OVER_CREDIT")
    card_runs.decide(**{**RELEASE, "cost": 1.0, "credit_left": 1.5})
