"""Loaded by Python at start, the stand-in's folder being on its path (app/electron/song-engine.ts); never part of a
person's copy.
- STAND_IN_DUMP_SECONDS: every thread's stack goes to the engine's log after that many seconds, again and again, so a
  check that sees the engine hang can say where (the lyric video check on GitHub's Windows, 2026-11-18).
- STAND_IN_FIX_SECONDS: Fix this line waits that long before it starts, still answering Cancel, so a check can see it at
  work and cancel it (app/scripts/check-line-fix.ts): on the stand-in's sample a press answers too fast to catch."""
import faulthandler
import importlib.abc
import importlib.util
import os
import sys
import time

if os.environ.get("STAND_IN_DUMP_SECONDS"):
    faulthandler.dump_traceback_later(float(os.environ["STAND_IN_DUMP_SECONDS"]), repeat=True, file=sys.stderr)


class _SlowFix(importlib.abc.MetaPathFinder):
    """Wraps music_engine.line_fix.fix_line as the module loads, the engine importing it only when a fix is asked for."""

    def find_spec(self, name, path, target=None):
        if name != "music_engine.line_fix":
            return None
        sys.meta_path.remove(self)
        spec = importlib.util.find_spec(name)
        real_loader = spec.loader

        class Loader(importlib.abc.Loader):
            def create_module(self, found):
                return real_loader.create_module(found)

            def exec_module(self, module):
                real_loader.exec_module(module)
                real = module.fix_line

                def slow_fix_line(*args, cancelled, **fields):
                    until = time.monotonic() + float(os.environ["STAND_IN_FIX_SECONDS"])
                    while time.monotonic() < until:
                        if cancelled():
                            raise module.FixCancelled
                        time.sleep(0.1)
                    return real(*args, cancelled=cancelled, **fields)
                module.fix_line = slow_fix_line

        spec.loader = Loader()
        return spec


if os.environ.get("STAND_IN_FIX_SECONDS"):
    sys.meta_path.insert(0, _SlowFix())
