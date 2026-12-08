"""Two guards on the text model while it writes a song's text: at most
WRITING_TOKENS_AT_MOST tokens, and an end as soon as its lyrics loop. One writing ran 3 minutes 15 seconds to ACE-Step's
limit of about 3,500 tokens and came back empty, a 259 s first song at 8 GB (the 0.1.44 gate, 2026-11-18); a writing
with no song length runs to that limit (llm_inference.py › _compute_max_new_tokens), and the lyrics decode at about
17 tokens a second on a card. Only the engine's own writing (acestep_engine.py › _write_text) is guarded: a person's
own lyrics go through another call and are never cut.

Both of ACE-Step's backends (nano-vLLM on the card, PyTorch elsewhere) ask the handler for its constrained processor
(_setup_constrained_processor) and call it on every step as processor(token_ids, logits), so the loop guard wraps that
processor; the length guard narrows the handler's length rule (_compute_max_new_tokens)."""
from __future__ import annotations

from contextlib import contextmanager
from typing import Any, Iterator

from .song_text import line_loop, sung_lyric_lines

# Measured on 116 writings of the app's chip ideas: a used
# writing's raw output a median 468 tokens, 902 at most. The cap was set just above (2026-11-18).
WRITING_TOKENS_AT_MOST = 1_000
CHECK_EVERY_TOKENS = 50  # how often the lyrics so far are read for a loop


@contextmanager
def guarded_writing(text: Any) -> Iterator[dict]:
    """While the text model (ACE-Step's LLMHandler) writes: the cap and the loop guard in place, then the handler as it
    was. Yields {"looped": whether a loop ended the writing}."""
    found = {"looped": False}
    compute, setup = text._compute_max_new_tokens, text._setup_constrained_processor

    def capped(*args, **kwargs) -> int:
        return min(compute(*args, **kwargs), WRITING_TOKENS_AT_MOST)

    def watched(*args, **kwargs):
        inner = setup(*args, **kwargs)
        return None if inner is None else LoopStop(inner, text.llm_tokenizer, found)

    text._compute_max_new_tokens, text._setup_constrained_processor = capped, watched
    try:
        yield found
    finally:  # the instance's own attributes gone, its class's methods answer again
        del text._compute_max_new_tokens, text._setup_constrained_processor


class LoopStop:
    """ACE-Step's constrained processor, which ends the writing once its lyrics loop (song_text.line_loop)."""

    OWN = ("_inner", "_tokenizer", "_found", "_steps", "_ending")

    def __init__(self, inner: Any, tokenizer: Any, found: dict):
        self._inner, self._tokenizer, self._found = inner, tokenizer, found
        self._steps = 0
        self._ending = False

    def __getattr__(self, name: str) -> Any:  # everything else is the processor's own (update_state, eos_token_id…)
        return getattr(self._inner, name)

    def __setattr__(self, name: str, value: Any) -> None:
        # ACE-Step sets the processor's state in some paths (llm_inference.py: state, codes_count): those reach it.
        if name in LoopStop.OWN:
            object.__setattr__(self, name, value)
        else:
            setattr(self._inner, name, value)

    def __call__(self, token_ids: Any, scores: Any) -> Any:
        scores = self._inner(token_ids, scores)
        self._steps += 1
        if not self._ending and self._steps % CHECK_EVERY_TOKENS == 0 and self._loops(token_ids):
            self._ending = self._found["looped"] = True
        if self._ending:  # only the end may come next
            scores = scores.clone() if hasattr(scores, "clone") else scores.copy()
            scores[...] = float("-inf")
            scores[..., self._inner.eos_token_id] = 0.0
        return scores

    def _loops(self, token_ids: Any) -> bool:
        """Whether the lyrics so far (after the reasoning's </think>, the last line left out as it may be half written)
        already loop."""
        ids = token_ids[0] if getattr(token_ids, "ndim", 1) == 2 else token_ids
        text = self._tokenizer.decode(ids.tolist() if hasattr(ids, "tolist") else list(ids))
        if "</think>" not in text:
            return False
        written = text.rsplit("</think>", 1)[1].split("\n")[:-1]
        return line_loop(sung_lyric_lines("\n".join(written)))
