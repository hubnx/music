"""The engine's messages: requests the app writes to its standard input, and events it reads back
from its standard output, one JSON object per line.

Requests:
    {"type": "make_song", "request_id": "…", "output_file": "/…/song.flac", "idea": "…",
     "lyrics": "…" or null, "instrumental": false, "length_seconds": 180 or null, "seed": 7 or null,
     "fallback_language": "en",    the computer's language, sung when the words don't say which
     "text": {"caption", "lyrics", "language", "bpm", "key", "time_signature"} or null,    another take
                                                of a song: its text as written, so nothing is written anew
     "name_line": "Happy birthday, dear Maya" or null,    the person's line, sung first in every chorus of the
                                                lyrics the engine writes (an occasion's name box)
     "time_lines": true}    false: no lyric timing after it (song_lines comes at once, its lines null), for a take
                                                made in the background, whose timing the hearing gives, and which
                                                no one should wait behind (the app's best take first)
    {"type": "redo_part", "request_id": "…", "output_file": "/…/take.flac", "source_file": "/…/song.flac",
     "caption", "lyrics", "language", "bpm", "key", "time_signature", "length_seconds", "mode": "keep_beat" | "new_idea", "start": 31.5,
     "end": 52.0, "seed": 7 or null, "time_lines": true}    the stretch from start to end made again, the rest kept;
                                                time_lines false as for make_song (the app's Fix this line tries)
    {"type": "restyle", "request_id": "…", "output_file": "/…/take.flac", "source_file": "/…/song.flac",
     "caption": "the new style", "lyrics", "language", "bpm", "key", "time_signature", "length_seconds",
     "instrumental": false, "strength": "close" | "balanced" | "free", "seed": 7 or null}    the whole song
                                                made again in another style, its words, tempo, key and length kept
    {"type": "fix_line", "request_id": "…", "output_file": "/…/take.flac", "source_file": "/…/song.flac", "lyrics",
     "language", "bpm": 120 or null, "line": 7, "lines": [{"text", "start", "end"}, …], "heard": [{"text", "sung"}, …]}
                                                Fix this line (line_fix.py): the heard line `line` of the take put back
                                                from the take's own singing of it elsewhere, judged by the frozen
                                                measures (line_seams.py); answered line_fixed or line_not_fixed
    {"type": "hear", "request_id": "…", "file": "/…/song.flac", "lyrics": "…", "language": "en"}    a filed take
                                                heard by the recognizer: which of its lines were really sung
    {"type": "cancel", "request_id": "…"}    takes effect between the song's stages
    {"type": "shutdown"}

Events:
    {"event": "loading", "stage": "models" | "engine", "fraction": 0.4}
    {"event": "ready", "computer": {…}, "settings": {…}, "warnings": ["…"]}
    {"event": "progress", "request_id": "…", "stage": "writing" | "music", "fraction": 0.5}
    {"event": "song_text", "request_id": "…", "caption", "lyrics", "bpm", "key", "time_signature",
     "language", "length_seconds"}
    {"event": "song_done", "request_id": "…", "output_file", "length_seconds", "seed", "seconds"}
    {"event": "line_fixed", "request_id": "…", "output_file", "copy_line": 14, "fit": 31.4}    Fix this line's take, in
                                                output_file; the line whose singing was laid in, counted from 1
    {"event": "line_not_fixed", "request_id": "…"}    no copy passed, or none was sung: the take stays as it was
    {"event": "song_lines", "request_id": "…", "lines": [{"text": "…", "start": 12.3 or null, "end": 15.8
     or null}, …] or null}    after song_done, once no song waits: each sung line, in order, and when
                                                it's sung if the timing is believable; null for none
    {"event": "song_heard", "request_id": "…", "lines": [{"text": "…", "checkable": true, "sung": 2,
     "passes": [{"start": 12.3, "end": 15.1}, {"start": 61.0, "end": 63.9}]}, …] or null}
                                                answers hear, once no song waits: each sung line, in order,
                                                how many times the take sang it (0: never) and when each pass
                                                began and ended, in the order sung; null when it couldn't be heard;
                                                "checkable" is false for vocables alone in both lines and unmarked_lines.
                                                "mostly_unheard": true with null lines when the recognizer heard
                                                under half the checkable lines; "little_singing": true when it recognized
                                                almost no words at all (hearing.py › Heard); "unmarked_lines", when
                                                mostly unheard, the lines as heard, to light those heard and mark none
    {"event": "cancelled", "request_id": "…"}
    {"event": "failed", "error": "<code>", "message": "…", "request_id": "…" or null}

Error codes are for the app, which words them for people: the engine never shows text to a person.
"""
import dataclasses
import json
import threading
from dataclasses import dataclass
from typing import IO, Any

SHORTEST_SONG_SECONDS = 30
LONGEST_SONG_SECONDS = 240  # the longest we've timed is 200 s; longer songs aren't offered yet
LONGEST_IDEA_CHARACTERS = 2000  # ACE-Step's own song descriptions run to 1,000 characters and more
LONGEST_LYRICS_CHARACTERS = 5000
LONGEST_NAME_LINE_CHARACTERS = 160  # an occasion's line around the longest name its box takes (studio-view.ts › NAME_LENGTH)


class BadRequest(ValueError):
    """A request the engine can't act on; the message names the field and why."""


@dataclass(frozen=True)
class SongText:
    """What a song sings and how: the text model's, or the person's own words with its style."""
    caption: str
    lyrics: str
    language: str
    bpm: int | None
    key: str
    time_signature: str


@dataclass(frozen=True)
class MakeSong:
    request_id: str
    output_file: str
    idea: str = ""
    lyrics: str | None = None  # None: the engine writes them from the idea
    instrumental: bool = False
    length_seconds: float | None = None  # None: the length the song's text suggests
    seed: int | None = None  # None: a new one
    fallback_language: str = "en"
    text: SongText | None = None  # another take of a song: its text as written; None: written anew
    name_line: str | None = None  # the person's line, sung first in every chorus of the written lyrics (an occasion's); None: none
    time_lines: bool = True  # False: no lyric timing after it, as for a take made in the background


@dataclass(frozen=True)
class RedoPart:
    """A stretch of a finished song made again, the rest kept (ACE-Step's repaint): its words,
    style, tempo and key are the song's own."""
    request_id: str
    output_file: str
    source_file: str
    caption: str
    lyrics: str
    language: str
    bpm: int | None
    key: str
    time_signature: str
    length_seconds: float
    start: float
    end: float
    seed: int | None = None
    # keep_beat: the rest is held at every step, so the new stretch follows the song's beat; new_idea:
    # held for the first step only, so the stretch is free of the old music. The rest is kept either way.
    mode: str = "keep_beat"
    time_lines: bool = True  # False: no lyric timing after it, as for Fix this line's tries, which the hearing times


REDO_MODES = ("keep_beat", "new_idea")


@dataclass(frozen=True)
class Restyle:
    """A finished song made again in another style (ACE-Step's cover): its words, tempo, key and length kept,
    its style the person's, how far from the source by the strength (acestep_engine.RESTYLE_SETTINGS)."""
    request_id: str
    output_file: str
    source_file: str
    caption: str  # the new style
    lyrics: str
    language: str
    bpm: int | None
    key: str
    time_signature: str
    length_seconds: float
    instrumental: bool = False
    strength: str = "balanced"
    seed: int | None = None


RESTYLE_STRENGTHS = ("close", "balanced", "free")


@dataclass(frozen=True)
class Hear:
    """A filed take heard by the recognizer (hearing.py): its file where the app keeps it now, and the
    lyrics and language it was sung from."""
    request_id: str
    file: str
    lyrics: str
    language: str


@dataclass(frozen=True)
class FixLine:
    """Fix this line (line_fix.py): one skipped line of a finished take, put back from the take's own singing of it
    elsewhere, only where no seam would be heard. `line` counts the heard lines; `lines` are the engine's line times
    and `heard` the take's hearing, as the app keeps them; lyrics and language are what the take is heard against."""
    request_id: str
    output_file: str
    source_file: str
    lyrics: str
    language: str
    bpm: int | None
    line: int
    lines: list
    heard: list


@dataclass(frozen=True)
class Cancel:
    request_id: str


@dataclass(frozen=True)
class Shutdown:
    pass


Request = MakeSong | RedoPart | Restyle | FixLine | Hear | Cancel | Shutdown
# ACE-Step's own floor is one frame, 40 ms; a word is about a quarter second.
SHORTEST_REDO_SECONDS = 0.25


def parse_request(line: str) -> Request:
    try:
        message = json.loads(line)
    except json.JSONDecodeError as error:
        raise BadRequest(f"not JSON: {error}") from None
    if not isinstance(message, dict):
        raise BadRequest("a request is a JSON object")
    kind = message.get("type")
    if kind == "make_song":
        return _make_song(message)
    if kind == "redo_part":
        return _redo_part(message)
    if kind == "restyle":
        return _restyle(message)
    if kind == "hear":
        return _hear(message)
    if kind == "fix_line":
        return _fix_line(message)
    if kind == "cancel":
        return Cancel(request_id=_text(message, "request_id"))
    if kind == "shutdown":
        return Shutdown()
    raise BadRequest(f"unknown type {kind!r}; the types are make_song, redo_part, restyle, fix_line, hear, cancel and shutdown")


def _hear(message: dict[str, Any]) -> Hear:
    file = _text(message, "file")
    if not file.endswith(".flac"):
        raise BadRequest("file must end in .flac, the format the engine writes")
    return Hear(request_id=_text(message, "request_id"), file=file,
                lyrics=_text(message, "lyrics", longest=LONGEST_LYRICS_CHARACTERS), language=_text(message, "language"))


def _redo_part(message: dict[str, Any]) -> RedoPart:
    files = {field: _text(message, field) for field in ("output_file", "source_file")}
    if not all(path.endswith(".flac") for path in files.values()):
        raise BadRequest("output_file and source_file must end in .flac, the format the engine writes")
    numbers = {}
    for field in ("length_seconds", "start", "end"):
        value = message.get(field)
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise BadRequest(f"{field} must be a number")
        numbers[field] = float(value)
    if not SHORTEST_SONG_SECONDS <= numbers["length_seconds"] <= LONGEST_SONG_SECONDS:
        raise BadRequest(f"length_seconds must be {SHORTEST_SONG_SECONDS}–{LONGEST_SONG_SECONDS}")
    if not 0 <= numbers["start"] < numbers["end"] <= numbers["length_seconds"] or numbers["end"] - numbers["start"] < SHORTEST_REDO_SECONDS:
        raise BadRequest(f"start and end must mark at least {SHORTEST_REDO_SECONDS} s inside the song")
    mode = message.get("mode", "keep_beat")
    if mode not in REDO_MODES:
        raise BadRequest(f"mode must be one of {', '.join(REDO_MODES)}")
    seed = message.get("seed")
    if seed is not None and (isinstance(seed, bool) or not isinstance(seed, int) or not 0 <= seed < 2**31):
        raise BadRequest("seed must be a whole number from 0 to 2147483647, or null")
    return RedoPart(request_id=_text(message, "request_id"), **files, **dataclasses.asdict(_song_text(message)), **numbers, seed=seed, mode=mode,
                    time_lines=message.get("time_lines", True) is not False)


def _fix_line(message: dict[str, Any]) -> FixLine:
    files = {field: _text(message, field) for field in ("output_file", "source_file")}
    if not all(path.endswith(".flac") for path in files.values()):
        raise BadRequest("output_file and source_file must end in .flac, the format the engine writes")
    bpm = message.get("bpm")
    if bpm is not None and (isinstance(bpm, bool) or not isinstance(bpm, int) or not 30 <= bpm <= 300):
        raise BadRequest("bpm must be a whole number from 30 to 300, or null")
    heard, lines = message.get("heard"), message.get("lines")
    if not isinstance(heard, list) or not all(isinstance(line, dict) and isinstance(line.get("text"), str) and isinstance(line.get("sung"), int)
                                              and not isinstance(line.get("sung"), bool) for line in heard):
        raise BadRequest("heard must be the take's hearing: a list of {text, sung}")
    if not isinstance(lines, list) or not all(isinstance(line, dict) and isinstance(line.get("text"), str) for line in lines):
        raise BadRequest("lines must be the take's line times: a list of {text, start, end}")
    index = message.get("line")
    if isinstance(index, bool) or not isinstance(index, int) or not 0 <= index < len(heard):
        raise BadRequest("line must count a heard line")
    return FixLine(request_id=_text(message, "request_id"), **files, lyrics=_text(message, "lyrics", longest=LONGEST_LYRICS_CHARACTERS),
                   language=_text(message, "language"), bpm=bpm, line=index, lines=lines, heard=heard)


def _restyle(message: dict[str, Any]) -> Restyle:
    files = {field: _text(message, field) for field in ("output_file", "source_file")}
    if not all(path.endswith(".flac") for path in files.values()):
        raise BadRequest("output_file and source_file must end in .flac, the format the engine writes")
    length = message.get("length_seconds")
    if isinstance(length, bool) or not isinstance(length, (int, float)) or not SHORTEST_SONG_SECONDS <= length <= LONGEST_SONG_SECONDS:
        raise BadRequest(f"length_seconds must be {SHORTEST_SONG_SECONDS}–{LONGEST_SONG_SECONDS}")
    instrumental = message.get("instrumental", False)
    if not isinstance(instrumental, bool):
        raise BadRequest("instrumental must be true or false")
    strength = message.get("strength", "balanced")
    if strength not in RESTYLE_STRENGTHS:
        raise BadRequest(f"strength must be one of {', '.join(RESTYLE_STRENGTHS)}")
    seed = message.get("seed")
    if seed is not None and (isinstance(seed, bool) or not isinstance(seed, int) or not 0 <= seed < 2**31):
        raise BadRequest("seed must be a whole number from 0 to 2147483647, or null")
    text = _song_text(message)
    if not text.caption.strip():
        raise BadRequest("caption must say the new style")
    return Restyle(request_id=_text(message, "request_id"), **files, **dataclasses.asdict(text), length_seconds=float(length),
                   instrumental=instrumental, strength=strength, seed=seed)


def _song_text(fields: dict[str, Any]) -> SongText:
    """A song's text, as a redo carries it and another take of the song does."""
    bpm = fields.get("bpm")
    if bpm is not None and (isinstance(bpm, bool) or not isinstance(bpm, int) or not 20 <= bpm <= 300):
        raise BadRequest("bpm must be a whole number from 20 to 300, or null")
    language = _text(fields, "language")
    if not language.isalpha() or not 2 <= len(language) <= 3:
        raise BadRequest("language must be a language code such as en")
    optional = {field: fields.get(field) or "" for field in ("key", "time_signature")}
    if not all(isinstance(value, str) and len(value) <= 40 for value in optional.values()):
        raise BadRequest("key and time_signature must be short text, or empty")
    return SongText(caption=_caption(fields), lyrics=_text(fields, "lyrics", longest=LONGEST_LYRICS_CHARACTERS),
                    language=language.lower(), bpm=bpm, **optional)


def _make_song(message: dict[str, Any]) -> MakeSong:
    output_file = _text(message, "output_file")
    if not output_file.endswith(".flac"):
        raise BadRequest("output_file must end in .flac, the format the engine writes")
    lyrics = message.get("lyrics")
    if lyrics is not None:
        lyrics = _text(message, "lyrics", longest=LONGEST_LYRICS_CHARACTERS)
    instrumental = message.get("instrumental", False)
    if not isinstance(instrumental, bool):
        raise BadRequest("instrumental must be true or false")
    if instrumental and lyrics is not None:
        raise BadRequest("a song can't have lyrics and be instrumental")
    length = message.get("length_seconds")
    if length is not None:
        if isinstance(length, bool) or not isinstance(length, (int, float)):
            raise BadRequest("length_seconds must be a number or null")
        if not SHORTEST_SONG_SECONDS <= length <= LONGEST_SONG_SECONDS:
            raise BadRequest(f"length_seconds must be {SHORTEST_SONG_SECONDS}–{LONGEST_SONG_SECONDS}")
    seed = message.get("seed")
    if seed is not None and (isinstance(seed, bool) or not isinstance(seed, int) or not 0 <= seed < 2**31):
        raise BadRequest("seed must be a whole number from 0 to 2147483647, or null")
    fallback_language = message.get("fallback_language", "en")
    if not isinstance(fallback_language, str) or not fallback_language.isalpha() or not 2 <= len(fallback_language) <= 3:
        raise BadRequest("fallback_language must be a language code such as en")
    idea = message.get("idea", "")
    if not isinstance(idea, str) or len(idea) > LONGEST_IDEA_CHARACTERS:
        raise BadRequest(f"idea must be text of at most {LONGEST_IDEA_CHARACTERS} characters")
    text = message.get("text")
    if text is not None:
        if not isinstance(text, dict):
            raise BadRequest("text must be an object, or null")
        if lyrics is not None:
            raise BadRequest("a take with its song's text takes its lyrics from there: lyrics must be null")
        text = _song_text(text)
    name_line = message.get("name_line")
    if name_line is not None:
        if not isinstance(name_line, str) or len(name_line) > LONGEST_NAME_LINE_CHARACTERS or "\n" in name_line:
            raise BadRequest(f"name_line must be one line of at most {LONGEST_NAME_LINE_CHARACTERS} characters, or null")
        if lyrics is not None or instrumental or text is not None:
            raise BadRequest("a name line is for lyrics the engine writes: lyrics, instrumental and text rule it out")
        name_line = name_line.strip() or None
    return MakeSong(
        request_id=_text(message, "request_id"),
        output_file=output_file,
        idea=idea.strip(),
        lyrics=lyrics,
        instrumental=instrumental,
        length_seconds=float(length) if length is not None else None,
        seed=seed,
        fallback_language=fallback_language.lower(),
        text=text,
        name_line=name_line,
        time_lines=message.get("time_lines", True) is not False,
    )


def _caption(message: dict[str, Any]) -> str:
    """A song's style may be empty: ACE-Step's text model can write none, and its song can still be redone."""
    caption = message.get("caption") or ""
    if not isinstance(caption, str) or len(caption) > LONGEST_IDEA_CHARACTERS:
        raise BadRequest(f"caption must be text of at most {LONGEST_IDEA_CHARACTERS} characters")
    return caption


def _text(message: dict[str, Any], field: str, longest: int = 1000) -> str:
    value = message.get(field)
    if not isinstance(value, str) or not value.strip():
        raise BadRequest(f"{field} must be non-empty text")
    if len(value) > longest:
        raise BadRequest(f"{field} must be at most {longest} characters")
    return value


def request_id_of(line: str) -> str | None:
    """The request_id of a line that isn't a valid request, when it has one."""
    try:
        message = json.loads(line)
    except json.JSONDecodeError:
        return None
    request_id = message.get("request_id") if isinstance(message, dict) else None
    return request_id if isinstance(request_id, str) and request_id.strip() else None


class Events:
    """Writes events for the app, one JSON line each, flushed at once so progress shows live.

    ACE-Step reports progress from its own thread, so writes take a lock."""

    def __init__(self, out: IO[str]):
        self._out = out
        self._lock = threading.Lock()

    def send(self, event: str, **fields: Any) -> None:
        line = json.dumps({"event": event, **fields}, ensure_ascii=False)
        with self._lock:
            self._out.write(line + "\n")
            self._out.flush()
