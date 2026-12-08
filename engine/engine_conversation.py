"""Talks to a running song engine as the app does (music_engine/protocol.py): one request a line in,
one event a line out, read on a thread so a wait can time out instead of hanging. For the checks on a
rented card (check_redo_lines.py) and the tests (tests/test_process.py). Only Python's own library."""
from __future__ import annotations

import json
import queue
import subprocess
import threading
from typing import IO


class EngineStopped(RuntimeError):
    """The engine ended before the event waited for came."""


class Conversation:
    def __init__(self, command: list[str], *, cwd: str | None = None, env: dict[str, str] | None = None,
                 log: IO[str] | None = None):
        """log: a file for the engine's standard error (its log); None keeps it here, to show on a failure."""
        self.process = subprocess.Popen(command, cwd=cwd, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                        stderr=log or subprocess.PIPE, text=True, encoding="utf-8")
        self.lines: queue.Queue[str | None] = queue.Queue()
        threading.Thread(target=self._read, name="engine-events", daemon=True).start()

    def _read(self) -> None:
        assert self.process.stdout is not None
        for line in self.process.stdout:
            self.lines.put(line)
        self.lines.put(None)

    def send(self, **request) -> None:
        assert self.process.stdin is not None
        self.process.stdin.write(json.dumps(request) + "\n")
        self.process.stdin.flush()

    def until(self, *events: str, seconds: float = 30) -> list[dict]:
        """Every event up to and including the first of these; each line must be JSON."""
        seen: list[dict] = []
        while True:
            try:
                line = self.lines.get(timeout=seconds)
            except queue.Empty:
                raise TimeoutError(f"no {events} within {seconds} s: {seen}") from None
            if line is None:
                raise EngineStopped(f"the engine stopped first: {seen}; {self._log_tail()}")
            seen.append(json.loads(line))
            if seen[-1]["event"] in events:
                return seen

    def close(self) -> int:
        """Ends the conversation (the engine shuts down when its input closes) and returns its exit code."""
        assert self.process.stdin is not None
        self.process.stdin.close()
        code = self.process.wait(timeout=20)
        if self.process.stderr is not None:
            self.process.stderr.close()
        return code

    def _log_tail(self) -> str:
        return self.process.stderr.read()[-2000:] if self.process.stderr is not None else "(the log is in its file)"
