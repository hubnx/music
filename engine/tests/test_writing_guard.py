"""The guards on the engine's writing (music_engine/writing_guard.py): a cap on its length, and an end as soon as its
lyrics loop, read as song_text.line_loop reads them."""
import numpy

from music_engine.writing_guard import CHECK_EVERY_TOKENS, WRITING_TOKENS_AT_MOST, LoopStop, guarded_writing

EOS = 0


class Words:
    """A tokenizer whose every token is a word or a line's end."""
    def __init__(self, text: str):
        self.tokens = [word for line in text.split("\n") for word in (line.split(" ") + ["\n"])]

    def decode(self, ids):
        return " ".join(self.tokens[i] for i in ids).replace(" \n ", "\n").replace(" \n", "\n")


class Processor:
    eos_token_id = EOS

    def __call__(self, token_ids, scores):
        return scores


def steps(text: str):
    """The writing token by token through a LoopStop: whether it ended it, and after how many tokens."""
    words, found = Words(text), {"looped": False}
    stop = LoopStop(Processor(), words, found)
    for count in range(1, len(words.tokens) + 1):
        scores = stop(numpy.array([list(range(count))]), numpy.zeros((1, len(words.tokens))))
        if found["looped"]:
            assert int(numpy.argmax(scores)) == EOS  # only the end may come next
            return True, count
    return False, len(words.tokens)


def test_a_writing_ends_soon_after_its_lyrics_loop():
    looping = "<think>bpm: 120</think>\n[Verse]\nRain on the window\n" + "See how the moon\n" * 44
    ended, at = steps(looping)
    assert ended and at < len(Words(looping).tokens) / 4  # a loop of 44 ends within its first quarter


def test_sung_sounds_or_an_ad_lib_repeated_never_end_a_writing():
    for intro in ("(Woo!)\n" * 6, "Ohhh\n" * 6, "(Oh-oh-oh)\n" * 6):
        song = "<think>bpm: 120</think>\n[Intro]\n" + intro + "[Verse]\n" + "\n".join(f"Line number {n} of the verse" for n in range(40)) + "\n"
        assert steps(song)[0] is False


def test_what_ace_step_sets_on_the_processor_reaches_it():
    inner = Processor()
    stop = LoopStop(inner, Words("x"), {"looped": False})
    stop.state, stop.codes_count = "codes", 0
    assert (inner.state, inner.codes_count) == ("codes", 0) and stop.state == "codes"


def test_the_reasoning_before_the_lyrics_is_never_read_for_a_loop():
    reasoning = "<think>\n" + "genre: pop\n" * 20 + "</think>\n[Verse]\n" + "\n".join(f"Line {n} goes here" for n in range(30)) + "\n"
    assert steps(reasoning)[0] is False


class Handler:
    llm_tokenizer = None

    def _compute_max_new_tokens(self, target_duration=None, generation_phase="cot", fallback_max=None):
        return 3500

    def _setup_constrained_processor(self, *args, **kwargs):
        return Processor()


def test_the_cap_holds_while_writing_and_the_handler_is_itself_again_after():
    handler = Handler()
    with guarded_writing(handler):
        assert handler._compute_max_new_tokens(target_duration=None, generation_phase="understand") == WRITING_TOKENS_AT_MOST
        assert isinstance(handler._setup_constrained_processor(), LoopStop)
    assert handler._compute_max_new_tokens() == 3500 and isinstance(handler._setup_constrained_processor(), Processor)
    assert CHECK_EVERY_TOKENS > 0
