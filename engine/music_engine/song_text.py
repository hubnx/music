"""Rules for a song's words, from the text experiment of 2026-11-02:
left free, the text model sang English ideas in Chinese, Slovak or Thai; locked to a language it was
right 10 times in 10. It also gives tempos at half speed and, now and then, empty or looping lyrics.

Pure functions, so they're tested without a graphics card."""
import re
import unicodedata

# ACE-Step's codes (acestep/constants.py › VALID_LANGUAGES).
LANGUAGES = {
    "ar", "az", "bg", "bn", "ca", "cs", "da", "de", "el", "en", "es", "fa", "fi", "fr", "he", "hi", "hr", "ht",
    "hu", "id", "is", "it", "ja", "ko", "la", "lt", "ms", "ne", "nl", "no", "pa", "pl", "pt", "ro", "ru", "sa",
    "sk", "sr", "sv", "sw", "ta", "te", "th", "tl", "tr", "uk", "ur", "vi", "yue", "zh",
}
# Languages an idea can ask to be sung in. A name counts only about singing ("in German", "a German
# song"), so "my German shepherd", "Persian cat" or "Greek mythology" don't; "Latin" is left out, as
# "Latin pop" is a style, not the language (review, 2026-11-02).
NAMED = {
    "english": "en", "spanish": "es", "french": "fr", "german": "de", "italian": "it", "portuguese": "pt",
    "brazilian": "pt", "japanese": "ja", "korean": "ko", "chinese": "zh", "mandarin": "zh", "cantonese": "yue",
    "russian": "ru", "ukrainian": "uk", "arabic": "ar", "hebrew": "he", "hindi": "hi", "turkish": "tr",
    "dutch": "nl", "swedish": "sv", "norwegian": "no", "danish": "da", "finnish": "fi", "polish": "pl",
    "czech": "cs", "greek": "el", "thai": "th", "vietnamese": "vi", "indonesian": "id", "malay": "ms",
    "tagalog": "tl", "filipino": "tl", "persian": "fa", "farsi": "fa", "bengali": "bn", "tamil": "ta",
    "telugu": "te", "urdu": "ur", "punjabi": "pa", "swahili": "sw", "romanian": "ro", "hungarian": "hu",
}
# Styles that are their language, whatever the words around them.
STYLES = {"k-pop": "ko", "kpop": "ko", "j-pop": "ja", "jpop": "ja", "c-pop": "zh", "mandopop": "zh", "cantopop": "yue"}
# Words after a language name that make it about the singing: "a Spanish love song", "Japanese anime opening".
ABOUT_SINGING = (r"(?:song|songs|lyrics|ballad|pop|rap|rock|hip-hop|hiphop|folk|anthem|opening|lullaby|track|love|"
                 r"music|version|cover|r&b|country|dance|anime|duet|carol|hymn|singer|vocals)")
# Writing systems and the language each points to; Latin is left to the common words below.
SCRIPTS = (
    ("HIRAGANA", "ja"), ("KATAKANA", "ja"), ("HANGUL", "ko"), ("CJK", "zh"), ("CYRILLIC", "ru"),
    ("ARABIC", "ar"), ("HEBREW", "he"), ("GREEK", "el"), ("THAI", "th"), ("DEVANAGARI", "hi"),
    ("BENGALI", "bn"), ("TAMIL", "ta"), ("TELUGU", "te"), ("GURMUKHI", "pa"),
)
# Other languages written in the writing system a language above stands for: among them, the
# computer's own language wins (review, 2026-11-03: a Ukrainian idea on a Ukrainian computer was sung
# in Russian, Persian in Arabic). Japanese is written with Chinese characters too.
SAME_SCRIPT = {"ru": {"uk", "bg", "sr"}, "ar": {"fa", "ur"}, "hi": {"ne", "sa"}, "zh": {"ja", "yue"}}
# The computer's language codes that ACE-Step names otherwise (Norwegian computers say nb).
LOCALE_CODES = {"nb": "no", "nn": "no", "fil": "tl"}
LATIN_SCRIPT_LANGUAGES = {
    "az", "ca", "cs", "da", "de", "en", "es", "fi", "fr", "hr", "ht", "hu", "id", "is", "it", "la", "lt", "ms",
    "nl", "no", "pl", "pt", "ro", "sk", "sv", "sw", "tl", "tr", "vi",
}
# Words common in one language and rare in the others, for ideas written in a Latin script.
COMMON_WORDS = {
    "en": {"the", "and", "about", "with", "song", "for", "my", "of", "a", "to", "love", "night"},
    "es": {"el", "la", "los", "las", "una", "canción", "sobre", "con", "para", "mi", "amor", "noche", "que", "y"},
    "fr": {"le", "la", "les", "une", "chanson", "sur", "avec", "pour", "mon", "ma", "amour", "nuit", "et", "de"},
    "de": {"der", "die", "das", "ein", "eine", "lied", "über", "mit", "für", "mein", "liebe", "nacht", "und"},
    "pt": {"o", "os", "uma", "canção", "música", "sobre", "com", "para", "meu", "minha", "amor", "noite", "e"},
    "it": {"il", "lo", "gli", "una", "canzone", "su", "con", "per", "mio", "mia", "amore", "notte", "e"},
}
# Words nearly every English lyric line has one of, for telling English from other languages in
# Latin letters.
ENGLISH_LYRIC_WORDS = {
    "i", "me", "my", "you", "your", "we", "our", "us", "he", "she", "it", "they", "the", "a", "an", "and",
    "or", "but", "to", "of", "in", "on", "at", "for", "with", "from", "is", "are", "was", "be", "been",
    "this", "that", "all", "so", "no", "not", "just", "can", "will", "oh", "yeah", "baby", "love",
    "heart", "night", "day", "like", "up", "down", "here", "there", "when", "where", "what", "how", "let",
    "go", "come", "know", "feel", "now", "never", "ever", "way", "through", "into", "out", "by", "too",
    "i'm", "you're", "we're", "it's", "don't", "can't", "every", "one", "as", "do",
}
SLOWEST_BPM, FASTEST_BPM = 60, 200


def singing_language(idea: str, lyrics: str | None, fallback: str) -> str:
    """The language to sing in: one the idea names, else the one the lyrics (or, without them, the
    idea) are written in, else the fallback: the computer's language, from the app."""
    fallback = LOCALE_CODES.get(fallback, fallback)
    asked = idea.lower()
    for style, language in STYLES.items():
        if re.search(rf"(?<![\w-]){re.escape(style)}(?![\w-])", asked):
            return language
    for name, language in NAMED.items():
        if re.search(rf"\bin {name}\b|\b{name}(?:-language)? {ABOUT_SINGING}\b", asked):
            return language
    text = lyrics if lyrics and lyrics.strip() else idea
    written = _script_language(text)
    if written:
        return fallback if fallback in SAME_SCRIPT.get(written, ()) else written
    words = re.findall(r"[^\W\d_]+", text.lower())
    scores = {language: sum(word in common for word in words) for language, common in COMMON_WORDS.items()}
    other = max((language for language in scores if language != "en"), key=lambda language: scores[language])
    if scores[other] >= 2 and scores[other] > scores["en"]:
        return other
    if scores["en"]:
        return "en"
    return fallback if fallback in LANGUAGES else "en"


def plausible_bpm(bpm: int | None) -> int | None:
    """Tempos the text model gives at half or double speed, brought into 60–200 BPM."""
    if not bpm or bpm <= 0:
        return None
    while bpm < SLOWEST_BPM:
        bpm *= 2
    while bpm > FASTEST_BPM:
        bpm //= 2
    return int(bpm)


# Sounds sung for their sound ("Ee-ya", "Ooh", "Mmm-hmm", "Shalala"): the app's own definition (app/src/lyric-lines.ts ›
# vocablesOnly), the same words and the same rule. engine/tests/test_song_text.py holds the two to one definition: these
# words read from the app's file, and the cases both test (app/tests/fixtures/vocables.json).
VOCABLES = frozenset({"ah", "ay", "ba", "da", "do", "eh", "ha", "hey", "hm", "ho", "huh", "la", "mhm", "na", "nah", "oh",
                      "sha", "uh", "whoa", "wo", "woah", "ya", "yay", "ye", "yeah", "yo"})
VOCABLE_LETTERS = frozenset({"a", "e", "m", "o"})  # only as a whole word ("Mmm", "Oooo"): "mama" is a word


def vocables_only(text: str) -> bool:
    """A line of vocables alone ("Ee-ya ee-ya", "(Ooh, ooh)", "Oh yeah!", "Shalala"); a word in any other script, or a
    number, makes it a line with words."""
    words = re.findall(r"[^\W_]+", text.lower())
    return bool(words) and all(_vocable(re.sub(r"(.)\1+", r"\1", word)) for word in words)


def _vocable(sound: str) -> bool:
    """A sound, its drawn-out letters drawn in, that's a vocable letter or splits into vocables one after another."""
    if sound in VOCABLE_LETTERS:
        return True
    splits = [True] + [False] * len(sound)
    for end in range(1, len(sound) + 1):
        splits[end] = any(end >= size and splits[end - size] and sound[end - size:end] in VOCABLES for size in (2, 3, 4))
    return splits[len(sound)]


def sung_lyric_lines(lyrics: str) -> list[str]:
    """The lines to sing, stripped: section names such as [Chorus] and blank lines left out."""
    return [line.strip() for line in lyrics.splitlines() if line.strip() and not line.strip().startswith("[")]


def line_loop(lines: list[str]) -> bool:
    """One line of words 4 times in a row, a loop the text model can fall into (once one appears it never goes away, so
    writing_guard.py ends a writing as soon as it does). A line of sung sounds, or an ad-lib wholly in brackets, doesn't
    count: "(Woo!)" or "Ohhh" four times in an intro refused whole, good songs: 3 of this rule's 5 refusals when
    they were read on 2026-11-18."""
    run = 1
    for previous, line in zip(lines, lines[1:]):
        counts = not (vocables_only(line) or (line.startswith("(") and line.endswith(")")))
        run = run + 1 if counts and line.lower() == previous.lower() else 1
        if run >= 4:
            return True
    return False


def lyrics_problem(lyrics: str, language: str) -> str | None:
    """Why written lyrics shouldn't be sung, or None: no sung lines, a line looping, a writing system
    that isn't the language's, or English lyrics mostly in another language."""
    lines = sung_lyric_lines(lyrics)
    if not lines:
        return "empty"
    # Too little variety counts every line, sung sounds too: a song of under 40% different lines (all 5 of its refusals
    # read were right, 2026-11-18). It can recover as more lines come, so no writing is ended early for it.
    if line_loop(lines) or (len(lines) >= 6 and len({line.lower() for line in lines}) / len(lines) < 0.4):
        return "repetitive"
    # Line by line: even one line in another writing system has the singer change language mid-song (the demo
    # video's English birthday song, 2026-11-12: two Chinese lines among 52, far under a whole song's 30%).
    # Other languages may come back romanized, which ACE-Step sings (its own test song is Japanese in Latin
    # letters), so only another non-Latin script is wrong; one shared with the language is its own (SAME_SCRIPT).
    for line in lines:
        written = _script_language(line)
        if written is not None and (language in LATIN_SCRIPT_LANGUAGES
                                    or (written != language and language not in SAME_SCRIPT.get(written, ()))):
            return "wrong_script"
    # Romanized Hindi passed as English once (2026-11-02): English lines carry common English words. A line of sung sounds
    # is neither English nor another language, so only lines with words are judged (2026-11-18: counted
    # as foreign, a song's "Ohhh"s could have it refused as the wrong language).
    if language == "en":
        worded = [line for line in lines if not vocables_only(line)]
        words_per_line = [set(re.findall(r"[a-z']+", line.lower())) for line in worded]
        foreign = sum(not (words & ENGLISH_LYRIC_WORDS) for words in words_per_line)
        if len(worded) >= 4 and foreign / len(worded) > 0.4:
            return "wrong_language"
    return None


def _script_language(text: str) -> str | None:
    """The language a non-Latin writing system points to, when most letters are in it."""
    counts: dict[str, int] = {}
    letters = 0
    for character in text:
        if not character.isalpha():
            continue
        letters += 1
        name = unicodedata.name(character, "")
        for script, language in SCRIPTS:
            if name.startswith(script):
                counts[language] = counts.get(language, 0) + 1
                break
    if not letters or not counts:
        return None
    if counts.get("ja"):  # kana anywhere means Japanese, written with Chinese characters too
        counts["ja"] += counts.pop("zh", 0)
    language, count = max(counts.items(), key=lambda item: item[1])
    return language if count / letters >= 0.3 else None


# How long the singing needs: 4.25 s a sung line, a lower bound from 29 real songs, whatever the tempo,
# so a length is raised only when lines would really be dropped.
SECONDS_PER_SUNG_LINE = 4.25


def sung_lines(lyrics: str) -> int:
    """The lines to sing: every line with words, section names such as [Chorus] left out."""
    return sum(1 for line in lyrics.split("\n") if line.strip() and not line.strip().startswith("["))


def seconds_needed(lyrics: str) -> float:
    return sung_lines(lyrics) * SECONDS_PER_SUNG_LINE



# Which refused writing to sing when every one was refused: one only holding a blocked term (the filter takes
# those lines out), then one that repeats itself, the most varied first, then one in another language or
# script, then an empty one.
REFUSALS_LEAST_BAD_FIRST = ("blocked_words", "repetitive", "wrong_language", "wrong_script", "empty")


def refusal_rank(problem: str, lyrics: str) -> tuple[int, float]:
    """Lower is less bad (REFUSALS_LEAST_BAD_FIRST); among the same refusal, more varied lines are less bad."""
    lines = [line.strip().lower() for line in lyrics.splitlines() if line.strip() and not line.strip().startswith("[")]
    varied = len(set(lines)) / len(lines) if lines else 0.0
    order = REFUSALS_LEAST_BAD_FIRST.index(problem) if problem in REFUSALS_LEAST_BAD_FIRST else len(REFUSALS_LEAST_BAD_FIRST)
    return order, -varied


# A chorus by its section name ([Chorus], [Chorus 2], [Final Chorus]), not a pre- or post-chorus.
CHORUS = re.compile(r"^\s*\[(?![^\]]*\b(?:pre|post)-?\s*chorus)[^\]]*\bchorus\b[^\]]*\]\s*$", re.IGNORECASE)


def with_name_line(lyrics: str, line: str) -> str:
    """The lyrics with the person's line (an occasion's, "Happy birthday, dear Maya") sung first in every chorus,
    or after the first sung line where there's no chorus. The text model kept a name it was given in 3 of 80
    writings, dropping it ("Happy birthday to you, dear") or cutting it short ("Oluwa") (check_making.py,
    2026-11-12), so the engine sings it itself, as typed."""
    lines = lyrics.split("\n")
    choruses = [index for index, text in enumerate(lines) if CHORUS.match(text)]
    if not choruses:
        first = next((index for index, text in enumerate(lines) if text.strip() and not text.strip().startswith("[")), len(lines) - 1)
        choruses = [first]
    for index in reversed(choruses):
        lines.insert(index + 1, line)
    return "\n".join(lines)
