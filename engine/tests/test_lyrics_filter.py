"""The filter on lyrics the AI writes (music_engine/lyrics_filter.py): what it must catch, in each language
it covers, and the innocent lines it must leave alone, since a line it catches is taken out of the song."""
import pytest

from music_engine.lyrics_filter import blocked_in, filtered, holds_blocked_terms


@pytest.mark.parametrize("line", [
    "Fuck this town, I'm leaving",
    "You motherfucking liar",  # a compound of a strong root
    "We fucked it up again",
    "Bullshit, all of it",
    "Them niggas on the corner",
    "Whores and thieves",
    "Pussies everywhere",  # -ies taken back to -y
    "A cocksucker's smile",  # added to the source's list
    "Two sluts at the bar",
])
def test_strong_english_is_caught(line):
    assert blocked_in(line, "en")


@pytest.mark.parametrize("line", [
    "Damn, it's hot tonight", "Go to hell and back", "Kick ass and take names", "You look so sexy",  # mild words stay
    "This girl on fire", "I'm all tied up in knots", "Tit for tat", "A cocky smile", "We cocked the gun",
    "Cocktails at the classy bar", "The assassin passed by", "Hardcore fans scream", "Tainted love",
    "Shall I hum it", "She's got spunk", "Making love all night",
])
def test_innocent_english_stays(line):
    assert blocked_in(line, "en") == []


def test_english_applies_to_every_language_but_not_its_words_that_mean_something_else():
    # The text model mixes English into other languages; but "dick" is German for thick, "negro" Spanish
    # for black, "kike" romanized Japanese for listen, "slut" Swedish for end.
    assert blocked_in("Fuck dich, sagt er", "de") == ["fuck"]
    assert blocked_in("Er ist so dick und rund", "de") == []
    assert blocked_in("Tu pelo negro brilla", "es") == []
    assert blocked_in("Kike, kimi no koe", "ja") == []
    assert blocked_in("Det är slut nu", "sv") == []
    assert blocked_in("Shitte iru yo", "ja") == []  # romanized Japanese "to know": roots are for English songs only
    assert blocked_in("Ride the dick", "en") == ["dick"]


@pytest.mark.parametrize("language, line", [
    ("es", "Hijo de puta, vete ya"), ("es", "Esos cabrones no saben"), ("es", "Las putas de la calle"),
    ("fr", "Putain, quelle nuit"), ("fr", "Ces connards de la ville"),
    ("de", "Scheiße, schon wieder"), ("de", "Du bist ein Arschloch"), ("de", "Diese Huren hier"),
    ("it", "Che cazzo vuoi"), ("it", "Siete solo stronzi"), ("it", "Quelle puttane"),
    ("pt", "Vai tomar no cu"), ("pt", "Caralho, que dia"), ("pt", "Essas putas"),
    ("zh", "他妈的，又下雨了"), ("zh", "操你妈"), ("ja", "ファック、もう嫌だ"), ("ja", "マザー・ファッカー"),
    ("ko", "씨발, 왜 이래"), ("ko", "개새끼야"),
])
def test_strong_words_in_other_languages_are_caught(language, line):
    assert blocked_in(line, language)


@pytest.mark.parametrize("language, line", [
    ("es", "La concha en la playa"), ("es", "Maldito amor, infierno de mi vida"),
    ("fr", "Un baiser sous la pluie"), ("fr", "Au fond du cul-de-sac"), ("fr", "Elle est folle de toi"),
    ("de", "Mit den Vögeln am Himmel"), ("de", "Nackt im Regen"),
    ("it", "La regina del mare"), ("it", "Un piatto di pesce e fave"), ("it", "I sorci in cantina"),
    ("pt", "Comer pão com cerveja"), ("pt", "Um pau de madeira"),
    ("zh", "妈妈的爱最温暖"), ("zh", "做爱情的奴隶"), ("zh", "生日你快乐"), ("zh", "听你妈的话"), ("zh", "女性的激情"),
    ("ja", "嫌いじゃない"), ("ja", "女の子の誘惑"), ("ja", "裸足で走る"), ("ja", "ファンタジーの世界"),
    ("ko", "날 보지 마"), ("ko", "미친 듯이 달려"), ("ko", "망가져 버린 나"), ("ko", "자지 마, 아직"),
])
def test_innocent_lines_in_other_languages_stay(language, line):
    assert blocked_in(line, language) == []


def test_full_width_letters_are_matched_as_plain_ones():
    assert blocked_in("ＦＵＣＫ", "en") == ["fuck"]


def test_a_language_without_a_list_still_gets_englishs():
    assert blocked_in("Fuck, sanoi hän", "fi") == ["fuck"]
    assert blocked_in("Rakkaus on kaunis", "fi") == []


def test_lines_holding_blocked_terms_are_taken_out_and_an_emptied_section_with_them():
    lyrics = "[Verse]\nOn the open road\nFuck this town\n\n[Chorus]\nShit happens\nBitch please\n\n[Outro]\nSing it loud"
    assert holds_blocked_terms(lyrics, "en")
    clean, removed = filtered(lyrics, "en")
    assert removed == 3
    assert clean == "[Verse]\nOn the open road\n\n[Outro]\nSing it loud"
    assert not holds_blocked_terms(clean, "en")


def test_clean_lyrics_come_back_as_they_were():
    lyrics = "[Intro]\n[Synth arpeggio]\n\n[Verse]\nOn the open road\nWith the windows down"
    assert filtered(lyrics, "en") == (lyrics, 0)
    assert not holds_blocked_terms(lyrics, "en")


def test_a_section_name_is_never_read_as_a_sung_line():
    assert not holds_blocked_terms("[Hardcore breakdown: fuck]\nOn the open road", "en")
