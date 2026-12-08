"""The matcher behind every take checked (docs/features/lyrics.md): which written lines a take sang."""
from music_engine.lyrics_heard import lines_heard, same_word, tokens

LYRICS = "[Verse]\nOn the open road\nWith the windows down\n\n[Chorus]\nSing it loud, sing it proud\nWe're losin' control tonight\n"


def transcript(*lines: str, seconds_per_word: float = 0.5) -> dict:
    """A recognizer's words with times, one segment per line sung, in the order given."""
    at = 10.0
    segments = []
    for line in lines:
        words = []
        for word in line.split():
            words.append({"word": f" {word}", "start": round(at, 2), "end": round(at + seconds_per_word, 2), "probability": 0.9})
            at += seconds_per_word
        segments.append({"start": words[0]["start"], "end": words[-1]["end"], "text": line, "words": words})
        at += 1.0
    return {"text": " ".join(lines), "segments": segments}


def test_words_compare_as_a_recogniser_writes_them():
    assert tokens("We're losin' control, tonight!") == ["we", "are", "losin", "control", "tonight"]
    assert tokens("Losing") == ["losin"]
    assert same_word("shadow", "shadows") and same_word("road", "road") and not same_word("road", "load")


def test_every_line_sung_once_in_order():
    heard = lines_heard(LYRICS, transcript("On the open road", "With the windows down", "Sing it loud sing it proud", "We are losing control tonight"))
    assert [line["sung"] for line in heard] == [1, 1, 1, 1]
    assert [line["text"] for line in heard] == ["On the open road", "With the windows down", "Sing it loud, sing it proud", "We're losin' control tonight"]
    # A pass ends with its last word: "On the open road", four words of half a second from 10 s.
    assert heard[0]["passes"] == [{"start": 10.0, "end": 12.0}] and heard[1]["passes"][0]["start"] > 12.0


def test_chinese_japanese_and_korean_compare_by_character():
    """Latin letters alone, every line of a Japanese song read as never sung (a card run, 2026-11-12)."""
    lyrics = "[Verse]\nみんなで歌おう\nこの瞬間を楽しもう\n[Chorus]\n友達よ"
    heard = lines_heard(lyrics, transcript("みんな で 歌おう", "友達 よ"))
    assert [line["sung"] for line in heard] == [1, 0, 1]
    assert tokens("歌おう") == ["歌", "お", "う"] and tokens("ＡＢＣ love") == ["abc", "love"]


def test_arabic_hebrew_russian_and_greek_lines_have_words_to_hear():
    """With Latin letters and CJK alone, an Arabic line had no words and read as never sung beside the Korean ones the
    take sang (the lyric video's check, 2026-11-17); written vowel marks are set aside, as a recognizer rarely writes them."""
    lyrics = "[Verse]\n바다로 가는 길\nأغنية للطريق الطويل\n[Chorus]\nПривет, мир\nשיר יפה מאוד"
    heard = lines_heard(lyrics, transcript("바다로 가는 길", "أغنية للطريق الطويل", "привет мир", "שיר יפה מאוד"))
    assert [line["sung"] for line in heard] == [1, 1, 1, 1]
    assert tokens("أُغْنِيَةٌ") == ["أغنية"] and tokens("corazón y alma") == ["corazón", "y", "alma"]


def test_a_skipped_line_counts_as_never_sung():
    heard = lines_heard(LYRICS, transcript("On the open road", "Sing it loud sing it proud", "We are losing control tonight"))
    assert [line["sung"] for line in heard] == [1, 0, 1, 1]
    assert heard[1]["passes"] == []


def test_a_line_sung_twice_counts_twice():
    heard = lines_heard(LYRICS, transcript("On the open road", "With the windows down", "Sing it loud sing it proud",
                                            "We are losing control tonight", "Sing it loud sing it proud", "We are losing control tonight"))
    assert [line["sung"] for line in heard] == [1, 1, 2, 2]
    # Each pass with its own times, in the order sung, so the lit line follows the chorus sung again.
    chorus = heard[2]["passes"]
    assert len(chorus) == 2 and chorus[0]["end"] < heard[3]["passes"][0]["start"] < heard[3]["passes"][0]["end"] < chorus[1]["start"]


def test_a_line_with_most_words_misheard_is_not_sung():
    heard = lines_heard(LYRICS, transcript("On the open road", "With a widow drowned", "Sing it loud sing it proud", "We are losing control tonight"))
    assert heard[1]["sung"] == 0 and heard[0]["sung"] == 1


def test_nothing_heard_means_nothing_sung():
    assert [line["sung"] for line in lines_heard(LYRICS, {"text": "", "segments": []})] == [0, 0, 0, 0]
