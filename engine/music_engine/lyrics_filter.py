"""The filter on lyrics the AI writes (docs/features/lyrics.md › Decided): a slur, strong profanity or an
explicit sexual term makes the text model write again, and a line still holding one is taken out before
singing. A person's own lyrics never pass through it, and mild words (damn, hell, ass, sexy) stay, as the
stores' age ratings allow. The lists, and what was changed in them:
blocked_words/README.md."""
from __future__ import annotations

import functools
import re
import unicodedata
from dataclasses import dataclass
from pathlib import Path

LISTS = Path(__file__).parent / "blocked_words"
WORD = re.compile(r"[^\W_]+")
SECTION = re.compile(r"^\s*\[.*\]\s*$")
# Written without spaces between words (Chinese, Japanese), or with endings joined to the word (Korean):
# a term matches anywhere in the line. Spaces and Japanese middle dots are ignored where words aren't spaced.
JOINED = frozenset({"zh", "ja", "ko"})
UNSPACED = frozenset({"zh", "ja"})
# Endings a term may take, so the lists needn't name every plural or tense. English leaves out -ed and -ing,
# which would turn "cock" into "cocked" and "cocking" (a gun).
ENDINGS = {
    "en": ("s", "es", "d", "er", "ers"),
    "es": ("s", "es"),
    "pt": ("s", "es"),
    "fr": ("s", "e", "es"),
    "de": ("e", "en", "er", "n", "s", "es"),
}
# Italian plurals change the last vowel: cazzi → cazzo, coglioni → coglione, puttane → puttana.
ITALIAN_SINGULARS = {"i": ("o", "e"), "e": ("a",)}
SHORTEST_STEM = 3  # an ending is taken off only when this much is left
# In English songs only: roots never innocent inside an English word, so compounds (motherfucking,
# bullshit) are caught. Inside another language's words they can be (romanized Japanese "shitte", to know).
ENGLISH_ROOTS = ("fuck", "shit", "cunt", "bitch", "whore", "nigga", "nigger")
# English terms that are everyday words in other languages (German dick, thick; Swedish slut, end, and
# sex, six; Spanish negro, black; Italian nude, bare; romanized Japanese kike, listen): English songs only.
ENGLISH_SONGS_ONLY = frozenset({"dick", "slut", "sex", "negro", "nude", "kike"})


@dataclass(frozen=True)
class Terms:
    """One language's list, ready to match."""
    words: frozenset[str]  # one-word terms
    phrases: tuple[tuple[str, ...], ...]  # terms of several words, as their words
    anywhere: tuple[str, ...]  # terms matched anywhere in a line (JOINED languages)


def _folded(text: str) -> str:
    """As compared: full-width letters made plain (NFKC), then case folded."""
    return unicodedata.normalize("NFKC", text).casefold()


def _unspaced(text: str) -> str:
    return re.sub(r"[\s・]", "", text)


@functools.cache
def terms(language: str) -> Terms | None:
    """A language's list, or None when there's none for it."""
    file = LISTS / f"{language}.txt"
    if not file.exists():
        # English applies to every song: without it the filter would pass everything, unseen.
        if language == "en":
            raise FileNotFoundError(f"the lyrics filter's English list is missing: {file}")
        return None
    entries = [_folded(line.strip()) for line in file.read_text(encoding="utf-8").splitlines()
               if line.strip() and not line.startswith("#")]
    if language in JOINED:
        return Terms(frozenset(), (), tuple(_unspaced(entry) if language in UNSPACED else entry for entry in entries))
    words: set[str] = set()
    phrases: list[tuple[str, ...]] = []
    for entry in entries:
        parts = tuple(WORD.findall(entry))
        if len(parts) == 1:
            words.add(parts[0])
        elif parts:
            phrases.append(parts)
    return Terms(frozenset(words), tuple(phrases), ())


def _bases(word: str, language: str) -> set[str]:
    """The word, and what it could be with an ending or a plural taken off."""
    bases = {word}
    for ending in ENDINGS.get(language, ()):
        if word.endswith(ending) and len(word) - len(ending) >= SHORTEST_STEM:
            bases.add(word[:-len(ending)])
    if language == "en" and word.endswith("ies") and len(word) > SHORTEST_STEM + 2:
        bases.add(word[:-3] + "y")  # pussies → pussy
    if language == "it" and word[-1:] in ITALIAN_SINGULARS and len(word) > SHORTEST_STEM:
        bases.update(word[:-1] + vowel for vowel in ITALIAN_SINGULARS[word[-1]])
    return bases


def blocked_in(line: str, language: str) -> list[str]:
    """The blocked terms in one line of lyrics, from the singing language's list and from English's, which
    the text model mixes into every language."""
    text = _folded(line)
    words = WORD.findall(text)
    found: list[str] = []
    for listed_language in dict.fromkeys((language, "en")):
        listed = terms(listed_language)
        if listed is None:
            continue
        if listed.anywhere:
            searched = _unspaced(text) if listed_language in UNSPACED else text
            found += [term for term in listed.anywhere if term in searched]
            continue
        skipped = ENGLISH_SONGS_ONLY if listed_language == "en" and language != "en" else frozenset()
        bases = [_bases(word, listed_language) for word in words]
        found += sorted({base for candidates in bases for base in candidates if base in listed.words and base not in skipped})
        for phrase in listed.phrases:
            size = len(phrase)
            if any(tuple(words[start:start + size - 1]) == phrase[:-1] and phrase[-1] in bases[start + size - 1]
                   for start in range(len(words) - size + 1)):
                found.append(" ".join(phrase))
        if listed_language == "en" and language == "en":
            found += [root for root in ENGLISH_ROOTS if any(root in word for word in words)]
    return list(dict.fromkeys(found))


def holds_blocked_terms(lyrics: str, language: str) -> bool:
    """Whether any sung line holds a blocked term: the text model then writes again."""
    return any(blocked_in(line, language) for line in lyrics.splitlines() if line.strip() and not SECTION.match(line))


def filtered(lyrics: str, language: str) -> tuple[str, int]:
    """The lyrics with every sung line holding a blocked term taken out, a section's name with them when
    none of its lines is left, and how many lines were taken out."""
    kept: list[str] = []
    removed = 0
    section_at: int | None = None  # where the current section's name is in kept
    section_sang = section_lost = False
    for line in lyrics.split("\n"):
        if SECTION.match(line):
            if section_at is not None and section_lost and not section_sang:
                del kept[section_at]
            section_at, section_sang, section_lost = len(kept), False, False
            kept.append(line)
        elif line.strip() and blocked_in(line, language):
            removed += 1
            section_lost = True
        else:
            kept.append(line)
            section_sang = section_sang or bool(line.strip())
    if section_at is not None and section_lost and not section_sang:
        del kept[section_at]
    # A taken-out section can leave two blank lines together, or one at either end.
    text = re.sub(r"\n{3,}", "\n\n", "\n".join(kept)).strip("\n")
    return text, removed
