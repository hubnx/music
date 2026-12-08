"""Which written lines a take really sang, from a recognizer's words with their times: the lyrics
check's matcher (check_lyrics_sung.py measured it), one place for the
check and the engine. A line counts as sung when more than half its words are heard in order; the
alignment may skip ahead or go back between lines, so a skipped verse and a chorus sung twice both
show (docs/features/lyrics.md › every take checked)."""
from __future__ import annotations

import difflib
import functools
import re
import unicodedata
from dataclasses import dataclass, field

# A word as compared: one character of Chinese, Japanese or Korean, which are compared character by character, as
# check_redo.py compares them, or a run of letters and digits in any other script. Latin letters alone, every line of
# a Japanese song read as never sung (a card run, 2026-11-12: 0 of 20 lines heard), and an Arabic, Hebrew, Russian or
# Greek line had no words at all, so it read as never sung beside lines that were (the lyric video's check, 2026-11-17).
CHARACTER_SCRIPTS = "\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af"
WORD = re.compile(rf"[{CHARACTER_SCRIPTS}]|(?:[^\W_{CHARACTER_SCRIPTS}]|')+")
APOSTROPHES = str.maketrans("’‘`", "'''")
CONTRACTED = {"re": "are", "m": "am", "ll": "will", "ve": "have", "d": "would"}


def tokens(text: str) -> list[str]:
    """Words as compared: lower case, "we're" as "we are" and "losin'" as "losing", as a recognizer
    may write either way what the lyrics write one way."""
    words = []
    # Vowel marks and other combining marks set aside (Arabic's harakat, Hebrew's points): written in some lyrics, rarely
    # by a recognizer. Composed letters (é, Korean syllables) are letters, kept whole.
    plain = "".join(character for character in unicodedata.normalize("NFKC", text) if unicodedata.category(character) != "Mn")
    for word in WORD.findall(plain.lower().translate(APOSTROPHES)):
        word = word.strip("'")
        head, _, tail = word.partition("'")
        if head and tail in CONTRACTED:
            words += [head, CONTRACTED[tail]]
            continue
        word = word.replace("'", "")
        if len(word) > 4 and word.endswith("ing"):
            word = word[:-1]
        if word:
            words.append(word)
    return words


@functools.lru_cache(maxsize=None)
def same_word(written: str, heard: str) -> bool:
    """Equal, or nearly, for longer words: a plural or one letter misheard ("shadow", "shadows")."""
    if written == heard:
        return True
    return min(len(written), len(heard)) >= 4 and difflib.SequenceMatcher(None, written, heard).ratio() >= 0.8


# Scores for the path through the lyrics: a word heard where written gains; one misheard, left out
# or added loses a little; moving to any line but the next costs about a line's worth of words, so a
# skip or repeat is counted only when the singing really goes there (four or more words heard). A whole
# line left out costs a flat two and a half words, less than its words one by one, so a sung line's
# words aren't split with an unsung neighbor's that happen to match ("the window" / "the windows").
MATCH, MISHEARD, GAP, JUMP, SKIPPED_LINE = 2.0, -1.0, -1.0, 10.0, -2.5


@dataclass
class Visit:
    """One pass of the singing through a written line."""
    line: int  # its index among the written sung lines
    matched: int = 0  # its words heard, in order
    times: list[float] = field(default_factory=list)  # when each was heard
    ends: list[float] = field(default_factory=list)  # when each ended


def visits(lines: list[list[str]], heard: list[tuple[str, float, float]]) -> list[Visit]:
    """The passes through the written lines that best explain the recognizer's words, in the order
    sung: a word-by-word alignment that may also, between lines, go to any other line, ahead (a skip)
    or back (a repeat). Each line may be passed through any number of times, or none."""
    flat = [word for words in lines for word in words]
    starts: dict[int, int] = {}  # the position in flat where each line with words begins → the line
    position = 0
    for index, words in enumerate(lines):
        if words:
            starts.setdefault(position, index)
        position += len(words)
    n, m = len(flat), len(heard)
    boundaries = sorted(set(starts) | {n})  # where the singing can go next: a line's start, or the end
    unreachable = float("-inf")
    score = [[unreachable] * (n + 1) for _ in range(m + 1)]  # score[j][i]: j words heard, i written passed
    back: list[list[tuple[str, int, int] | None]] = [[None] * (n + 1) for _ in range(m + 1)]

    def within_column(j: int) -> None:
        column, pointers = score[j], back[j]
        for pass_number in range(2):  # written words left out; then, after a move, those after where it landed
            for i in range(1, n + 1):
                if column[i - 1] + GAP > column[i]:
                    column[i], pointers[i] = column[i - 1] + GAP, ("left_out", i - 1, j)
            for start, end in zip(boundaries, boundaries[1:]):  # a whole line left out, at its flat cost
                if column[start] + SKIPPED_LINE > column[end]:
                    column[end], pointers[end] = column[start] + SKIPPED_LINE, ("skipped_line", start, j)
            if pass_number == 0:
                best = max(boundaries, key=column.__getitem__)
                for boundary in boundaries:
                    if column[best] - JUMP > column[boundary]:
                        column[boundary], pointers[boundary] = column[best] - JUMP, ("moved", best, j)

    score[0][0] = 0.0
    within_column(0)
    for j in range(1, m + 1):
        word = heard[j - 1][0]
        before, column, pointers = score[j - 1], score[j], back[j]
        for i in range(n + 1):
            column[i], pointers[i] = before[i] + GAP, ("added", i, j - 1)
            if i:
                heard_right = same_word(flat[i - 1], word)
                gain = before[i - 1] + (MATCH if heard_right else MISHEARD)
                if gain > column[i]:
                    column[i], pointers[i] = gain, ("heard" if heard_right else "misheard", i - 1, j - 1)
        within_column(j)

    path = []
    i, j = n, m
    while (i, j) != (0, 0):
        step, before_i, before_j = back[j][i]
        path.append((step, i, j))
        i, j = before_i, before_j
    found: list[Visit] = []
    for step, i, j in reversed(path):
        if step in ("heard", "misheard", "left_out"):
            if i - 1 in starts:
                found.append(Visit(starts[i - 1]))
            if step == "heard":
                found[-1].matched += 1
                found[-1].times.append(heard[j - 1][1])
                found[-1].ends.append(heard[j - 1][2])
    return found


def heard_words(transcript: dict) -> list[tuple[str, float, float]]:
    """The recognizer's words with when each began and ended, as Whisper's transcript gives them."""
    return [(word, piece["start"], piece.get("end", piece["start"])) for segment in transcript["segments"]
            for piece in segment.get("words", []) for word in tokens(piece["word"])]


def is_sung(visit: Visit, words: list[str]) -> bool:
    """Most of its words heard, in order."""
    return 2 * visit.matched > len(words)


def sung_lines(lyrics: str) -> list[str]:
    """The lines to sing, in order: every line with words, section names such as [Chorus] left out."""
    return [line for line in lyrics.split("\n") if line.strip() and not line.strip().startswith("[")]


def lines_heard(lyrics: str, transcript: dict) -> list[dict]:
    """Each written sung line, in order, with how many times it was sung (0: never) and when each sung pass
    began and ended (its first heard word's start to its last's end), in the order sung: what the app marks
    in the lyrics, lights as the take plays, so a part sung again lights again, and takes its line times
    from when ACE-Step's own were judged implausible (docs/features/lyrics.md)."""
    written = sung_lines(lyrics)
    lines = [tokens(text) for text in written]
    passes: list[list[dict]] = [[] for _ in written]
    for visit in visits(lines, heard_words(transcript)):
        if is_sung(visit, lines[visit.line]):  # most of its words heard, so it has their times
            passes[visit.line].append({"start": round(visit.times[0], 2), "end": round(visit.ends[-1], 2)})
    return [{"text": text, "sung": len(sung), "passes": sung} for text, sung in zip(written, passes)]
