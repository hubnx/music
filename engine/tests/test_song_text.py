import json
import re
from pathlib import Path

import pytest

from music_engine.song_text import lyrics_problem, plausible_bpm, refusal_rank, singing_language, with_name_line


@pytest.mark.parametrize("idea, lyrics, fallback, language", [
    ("a love song in Spanish", None, "en", "es"),
    ("a K-pop dance song", None, "en", "ko"),
    ("an upbeat pop song about a summer road trip", None, "de", "en"),  # written in English
    ("flamenco with Spanish guitar about the sea", None, "en", "en"),  # an instrument, not the singing
    ("a Spanish love song", None, "en", "es"),
    ("a Japanese anime opening about friendship", None, "en", "ja"),
    # Seen in the review, 2026-11-02: words that name a language without asking for it.
    ("an upbeat latin pop song", None, "en", "en"),
    ("a reggaeton song with a latin beat", None, "en", "en"),
    ("a song about my german shepherd", None, "en", "en"),
    ("a lullaby for my persian cat", None, "en", "en"),
    ("an epic song about greek mythology", None, "en", "en"),
    ("夏の海の歌", None, "en", "ja"),
    ("关于夏天的歌", None, "en", "zh"),
    ("여름 노래", None, "en", "ko"),
    ("песня о лете", None, "en", "ru"),
    # The computer's own language wins among those sharing a writing system (review, 2026-11-03).
    ("пісня про літо", None, "uk", "uk"),
    ("ترانه‌ای درباره دریا", None, "fa", "fa"),
    ("夏祭り", None, "ja", "ja"),
    ("", None, "nb", "no"),  # Norwegian computers say nb; ACE-Step says no
    ("", None, "fil", "tl"),
    ("una canción sobre el amor y la noche", None, "en", "es"),
    ("une chanson sur la nuit et l'amour", None, "en", "fr"),
    ("ein Lied über die Liebe und die Nacht", None, "en", "de"),
    ("", None, "de", "de"),  # a surprise: the computer's language
    ("", None, "xx", "en"),  # a language ACE-Step doesn't know
    ("sad piano", "[Verse]\nla luna y el mar, la noche y el amor", "en", "es"),  # the user's own lyrics decide
])
def test_singing_language(idea, lyrics, fallback, language):
    assert singing_language(idea, lyrics, fallback) == language


@pytest.mark.parametrize("given, plausible", [(33, 66), (38, 76), (50, 100), (120, 120), (180, 180), (400, 200),
                                              (None, None), (0, None)])
def test_tempos_come_into_range(given, plausible):
    assert plausible_bpm(given) == plausible


@pytest.mark.parametrize("lyrics, language, problem", [
    ("[Verse]\n[Chorus]", "en", "empty"),
    ("[Verse]\nDame a ti\nDame a ti\nDame a ti\nDame a ti", "es", "repetitive"),
    ("[Verse]\nWhoa-oh\nขอสักบอกว่ารักกัน\nจะมีวันลีนี้\nฉันขอสักบอกว่า", "en", "wrong_script"),  # seen 2026-11-02
    ("[Verse]\nKouen no machi de, doko made mo yukeru\nMachi no akari ga kagayaku yoru", "ja", None),  # romaji
    ("[Verse]\nขอสักบอกว่ารักกัน\nจะมีวันลีนี้", "ja", "wrong_script"),
    ("[Verse]\nشب و ماه و دریا\nترانه‌ای برای تو", "fa", None),  # Persian is written in Arabic letters
    ("[Verse]\nпісня про літо\nсонце і море", "uk", None),
    # Seen 2026-11-02, under an English lock:
    ("[Verse]\nHappy birthday to you, dear mom\nYeh hi aapke saath hain\nDoston ki madad ki padegi\n"
     "Yaad aayenge hum yahan", "en", "wrong_language"),
    ("[Verse]\nSunrise with your smile so bright\nRunning wild through the golden light\n"
     "Got the rhythm in our heartbeat sound\nLove's a wave we can't be found", "en", None),
    ("[Verse]\nLittle one, your dreams take flight\nCarry on through the starry night\n"
     "Though the world is cold and gray\nI'll be here to make them stay", "en", None),
    ("[Verse]\n朝日が昇る\n笑顔がはじける\n君の声が", "ja", None),
    ("[Verse]\nSnowflakes fall and the lights aglow\nMagic fills the air we know", "en", None),
    ("[Verse]\nYeah\nYeah\nUh\nUh\nYeah\nUh", "en", "repetitive"),
    # Sung sounds or an ad-lib four times in a row aren't a loop (decided 2026-11-18); a line of words is.
    ("[Intro]\n(Woo!)\n(Woo!)\n(Woo!)\n(Woo!)\n[Verse]\nSunrise with your smile so bright\nRunning wild through the golden light\n"
     "Got the rhythm in our heartbeat sound\nLove's a wave we can't be found\n[Chorus]\nWe can dance until the morning\n"
     "Take my hand and hold on tight\nEvery heartbeat is a warning\nThat we're gonna shine tonight", "en", None),
    ("[Intro]\nOhhh\nOhhh\nOhhh\nOhhh\n[Verse]\nLittle one, your dreams take flight\nCarry on through the starry night\n"
     "Though the world is cold and gray\nI'll be here to make them stay\n[Chorus]\nSleep now, close your eyes\n"
     "The moon will keep you warm\nI'll be with you when you rise\nSafe from every storm", "en", None),
    ("[Verse]\nSee how the moon\nSee how the moon\nSee how the moon\nSee how the moon", "en", "repetitive"),
    # Sung sounds are neither English nor another language: an English song with many isn't the wrong language...
    ("[Intro]\nOhhh\n(Woo!)\nYeah yeah\nOh-oh-oh\nLa la la\n[Verse]\nSunrise with your smile so bright\nRunning wild through the golden light\n"
     "Got the rhythm in our heartbeat sound\nLove's a wave we can't be found", "en", None),
    # ...and one in another language still is, whatever sung sounds come with it.
    ("[Intro]\nOhhh\nOhhh yeah\n[Verse]\nYeh hi aapke saath hain\nDoston ki madad ki padegi\nYaad aayenge hum yahan\n"
     "Dil se dil tak", "en", "wrong_language"),
    # The demo video's, 2026-11-12: two Chinese lines in an English song, far under a whole song's 30%.
    ("[Intro]\nYo, check out my mic check\nGotta be real quick\nThis one's for the best\n\n[Verse 1]\n"
     "每天起床都得面对镜子\n看自己脸上写着不变的历史 (Uh-huh)\nMaybe I should go to school\nBut the principal said I need to do some cool\n"
     "Teacher's laugh, I'm just a fool\nGot my headphones on, feeling cool\n\n[Chorus]\nHappy birthday, dear Maya\n"
     "Oh no, school life is a joke\nPlaying with the book, it's a joke", "en", "wrong_script"),
    ("[Verse]\n朝日が昇る\n笑顔がはじける\n未来永劫", "ja", None),  # a line of Chinese characters alone is still Japanese
    ("[Verse]\n月亮代表我的心\n사랑해요 너를", "zh", "wrong_script"),  # Korean in a Chinese song
    ("[Verse]\n月亮代表我的心\nBaby I love you", "zh", None),  # an English hook in a Chinese song is common
])
def test_lyrics_problems(lyrics, language, problem):
    assert lyrics_problem(lyrics, language) == problem


def test_the_singing_time_counts_sung_lines_only():
    from music_engine.song_text import seconds_needed, sung_lines

    lyrics = "[Verse]\nOn the open road\n\nWith the windows down\n[Chorus]\nSing it loud\n"
    assert sung_lines(lyrics) == 3
    assert seconds_needed(lyrics) == 3 * 4.25



def test_a_name_line_opens_every_chorus_but_not_a_pre_chorus():
    lyrics = "[Verse]\nOn the road\n[Pre-Chorus]\nHere it comes\n[Chorus]\nSing it loud\n[Verse 2]\nStill here\n[Final Chorus]\nSing it loud"
    assert with_name_line(lyrics, "Happy birthday, dear Maya") == (
        "[Verse]\nOn the road\n[Pre-Chorus]\nHere it comes\n[Chorus]\nHappy birthday, dear Maya\nSing it loud\n"
        "[Verse 2]\nStill here\n[Final Chorus]\nHappy birthday, dear Maya\nSing it loud")


def test_without_a_chorus_the_name_line_follows_the_first_sung_line():
    assert with_name_line("[Verse]\nOn the road\nStill here", "Thank you, Mr. Thompson") == "[Verse]\nOn the road\nThank you, Mr. Thompson\nStill here"


def test_the_least_bad_refused_writing_is_one_only_blocked_then_the_most_varied_repetition():
    varied, looping = "a\nb\nc\nd\na\na", "a\na\na\na\nb\nb"
    ranked = sorted([("wrong_language", varied), ("repetitive", looping), ("repetitive", varied), ("blocked_words", looping)],
                    key=lambda writing: refusal_rank(*writing))
    assert ranked == [("blocked_words", looping), ("repetitive", varied), ("repetitive", looping), ("wrong_language", varied)]


# One definition of sung sounds for the app and the engine (song_text.vocables_only, lyric-lines.ts › vocablesOnly): the
# engine's words are the app's, read from its file, and both pass the same cases.
APP = Path(__file__).resolve().parents[2] / "app"


def test_the_engines_sung_sounds_are_the_apps():
    from music_engine.song_text import VOCABLE_LETTERS, VOCABLES

    source = (APP / "src" / "lyric-lines.ts").read_text(encoding="utf-8")
    listed = lambda name: set(re.findall(r'"([^"]+)"', re.search(name + r" = new Set\(\[(.*?)\]\)", source, re.S).group(1)))  # noqa: E731
    assert VOCABLES == listed("VOCABLES") and VOCABLE_LETTERS == listed("VOCABLE_LETTERS")


def test_the_engine_tells_sung_sounds_as_the_app_does():
    from music_engine.song_text import vocables_only

    cases = json.loads((APP / "tests" / "fixtures" / "vocables.json").read_text(encoding="utf-8"))
    assert [line for line in cases["vocables"] if not vocables_only(line)] == []
    assert [line for line in cases["words"] if vocables_only(line)] == []
