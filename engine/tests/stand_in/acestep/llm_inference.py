from ._stand_in import record


class LLMHandler:
    """ACE-Step's text model handler, as far as the engine reaches into it: its length rule and its constrained
    processor are what music_engine/writing_guard.py narrows while the engine writes."""
    llm_tokenizer = None

    def initialize(self, **settings):
        record("text_initialize", **settings)
        return "ok", True

    def _compute_max_new_tokens(self, target_duration=None, generation_phase="cot", fallback_max=None):
        return 3500  # about ACE-Step's own, for a writing with no song length

    def _setup_constrained_processor(self, *args, **settings):
        return None
