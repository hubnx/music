import os
import time
from types import SimpleNamespace

from ._stand_in import flag, record


class AceStepHandler:
    device = "cuda"

    def is_flash_attention_available(self, device):
        return False

    def initialize_service(self, **settings):
        record("initialize_service", **settings)
        if flag("STAND_IN_FAIL_COMPILE") and settings["compile_model"]:
            raise RuntimeError("stand-in: compiling needs a C compiler")
        if flag("STAND_IN_NOISY"):
            print("stand-in ACE-Step printing to standard output while loading")
        time.sleep(float(os.environ.get("STAND_IN_LOAD_SECONDS", "0")))  # a real load takes about a minute on a Mac
        return "ok", True

    def get_lyric_timestamp(self, lyric_token_ids, total_duration_seconds, **inputs):
        """As ACE-Step's: one timed sentence per line of the lyrics, section names included."""
        record("get_lyric_timestamp", vocal_language=inputs.get("vocal_language"))
        if flag("STAND_IN_FAIL_TIMING"):
            return {"success": False, "error": "stand-in: no attention returned"}
        lines = [line.strip() for line in lyric_token_ids[0].split("\n") if line.strip()]
        step = total_duration_seconds / max(len(lines), 1)
        return {"success": True, "error": None, "sentence_timestamps": [
            SimpleNamespace(text=line, start=index * step, end=index * step + min(step - 0.5, 4.0)) for index, line in enumerate(lines)]}
