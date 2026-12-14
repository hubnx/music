"""Whether ACE-Step's sound model sings the lyrics it is given, and what we can send to help it.

The song from the app's laptop test (2026-11-04) came out with words dropped, a
take that skipped its chorus and everything after it, and verse 3 and a chorus sung twice. Its
lyrics, from Simple Mode, had 41 sung lines in 171 s, a bridge copying verse 2 and five copies of the
chorus. This makes it again from the same caption, tempo and key, changing only what the app sends,
with the same seeds for every variant, and has Whisper hear every take:
    A  the lyrics as written
    B  fewer copies (fewer_copies)
    C  B with its length fitted to its lines (fitted_length)
    D  A with 16 steps instead of 8, which ACE-Step doesn't allow its turbo model (it makes A's take)
    E  A with its length fitted to its lines
    F  C with each chorus's name numbered (numbered_choruses)
    G  A at the app's longest length, 240 s
    H  B at 240 s
With --simple-mode it also asks Simple Mode for lyrics to everyday ideas, to count how often they
are shaped like that song's. ACE-Step is called directly, with the engine's settings for the card
(music_engine/acestep_engine.py › _make_music), not through the engine's protocol.

From music/ (uv and the Modal tool stay in local/, which git ignores):
    UV_CACHE_DIR=local/uv-cache UV_PYTHON_INSTALL_DIR=local/python local/tools/uvx --python 3.12 \\
      --with 'cbor2<6' modal run engine/check_lyrics_sung.py --variants A,B,D --simple-mode
adding --run <name> (default owner-song), --seeds 1001,2002,3003, --gpu L4, and --compare-with
<earlier run>,<another> to put earlier runs' takes in the same tables. The takes, Whisper's
transcripts, results.json and summary.txt land in local/lyrics-check/<name>; an earlier run of that
name moves aside under its date. Measured again from those files, on this Mac, with no card, and
with other runs' takes in the same tables:
    python3 engine/check_lyrics_sung.py --measure local/lyrics-check/<name> [<earlier run> ...]

Card side, run by the engine's own Python: --make <plan.json> makes the songs (and Simple Mode's
lyrics), --hear <plan.json> transcribes them; Whisper is installed between the two, as in
check_on_modal.py, so it can't change the songs."""
from __future__ import annotations

import json
import re
import statistics
import subprocess
import sys
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

ENGINE = Path(__file__).resolve().parent
LYRICS_CHECK = ENGINE.parent / "local" / "lyrics-check"

# The laptop test's song, from the app's log of 2026-11-04: Simple Mode's caption and lyrics, and the tempo,
# key and length the app sent.
OWNER_SONG = {
    "caption": "A determined hip-hop track built on a steady, classic boom-bap drum machine beat and a simple, "
               "looping synth bassline. A confident male rapper delivers verses with a clear, rhythmic flow. The "
               "chorus expands the soundscape with layered, harmonized vocals soaked in reverb, creating an anthemic "
               "and spacious feel. The arrangement follows a conventional verse-chorus structure, including a brief "
               "breakdown where the beat simplifies to emphasize the vocal delivery before building back into a "
               "powerful, repeated chorus that drives the song to its conclusion.",
    "bpm": 80,
    "key": "C minor",
    "time_signature": "4",
    "length": 171,
    "language": "en",
    "lyrics": """[Intro]
[Synth arpeggio and drum beat]

[Verse 1]
Steppin' out the house, feel the rhythm in my veins
Shadows in the alleys but I'm breakin' free from chains
Climbin' up the ladder, I'm a beast, ain't no cage
Words flyin' like a feather, makin' waves in every page

[Chorus]
Rise up to the sky, let the thunder roll
Heartbeats like the bass, rockin' your soul
No lookin' back, no, no
We're losin' control, we're shinin' like the sun
Gonna take this road

[Verse 2]
Dreams are my armor, I'm the shield, I'm the shield
Every step I take is sharper than a blade, never yield
Voices in my head sayin' go, go, go, go
But I'm built for the battle, watch me steal the show

[Chorus]
Rise up to the sky, let the thunder roll
Heartbeats like the bass, rockin' your soul
No lookin' back, no, no
We're losin' control, we're shinin' like the sun
Gonna take this road

[Bridge]
Dreams are my armor, I'm the shield, I'm the shield
Every step I take is sharper than a blade, never yield
Voices in my head sayin' go, go, go, go
But I'm built for the battle, watch me steal the show

[Chorus]
Rise up to the sky, let the thunder roll
Heartbeats like the bass, rockin' your soul
No lookin' back, no, no
We're losin' control, we're shinin' like the sun
Gonna take this road

[Verse 3]
Whispers in the dark but I'll break through the noise
Every beat I drop is like a brand new choice
Feel the power surge, it's like lightning in the veins
We're the future and the past, yeah we're breakin' chains

[Chorus]
Rise up to the sky, let the thunder roll
Heartbeats like the bass, rockin' your soul
No lookin' back, no, no
We're losin' control, we're shinin' like the sun
Gonna take this road

[Outro]
Rise up to the sky, let the thunder roll
Heartbeats like the bass, rockin' your soul
No lookin' back, no, no
We're losin' control, we're shinin' like the sun
Gonna take this road
[Music fades out]""",
}
SEEDS = (1001, 2002, 3003)
VARIANTS = {
    "A": "the lyrics as written",
    "B": "fewer copies: a copied section dropped, at most 3 choruses, a chorus-copying outro cut to 2 lines",
    "C": "B, with its length fitted to its lines",
    # ACE-Step clamps its turbo model to 8 steps ("infer_steps 16 exceeds maximum 8"), so these takes
    # are A's, byte for byte (2026-11-04).
    "D": "A, with 16 steps asked for (ACE-Step makes 8 on its turbo model: A's takes again)",
    "E": "A, with its length fitted to its lines",
    "F": "C, with each chorus's name numbered: [Chorus 1], [Chorus 2], [Chorus 3]",
    # After C and E (2026-11-04): less time per line lost more verses, so the other way, toward
    # ACE-Step's own examples (about 7 sung lines a minute), within the app's longest length.
    "G": "A, at the app's longest length",
    "H": "B, at the app's longest length",
}
# The engine's (music_engine/acestep_engine.py, computer.py, models.py), copied because this check
# must not import the engine while its protocol changes; keep them in step.
SOUND_MODEL = "acestep-v15-turbo"
SOUND_MODEL_STEPS = 8
TEXT_MODEL = "acestep-5Hz-lm-0.6B"
TEXT_TEMPERATURE = 0.7
KEEP_MODELS_ON_CARD_FROM_GB = 12
PINNED_MODELS = {
    "ACE-Music/Ace-Step1.5": "19671f406d603126926c1b7e2adc169acbcade22",
    "ACE-Music/acestep-5Hz-lm-0.6B": "148d8ea0225bdab342ee1ae3a354275ccd60ca80",
}
BIG_TEXT_MODEL = "acestep-5Hz-lm-1.7B"  # part of ACE-Step's main model, which the engine leaves out
DEFAULT_LENGTH_SECONDS, SUGGESTED_LENGTHS = 180, (60, 240)
WHISPER_MODEL = "large-v3-turbo"  # check_line_timing.py's
# Everyday ideas across the styles people ask for (check_songs.IDEAS and the engine's surprises among
# them), for how Simple Mode shapes lyrics; two takes each, as its writing is random.
SIMPLE_MODE_IDEAS = (
    "an upbeat pop song about a summer road trip",
    "a dreamy synth-pop song about city lights at night",
    "a pop song about falling in love with my best friend",
    "a birthday song for my friend Maya",
    "a rock anthem for my soccer team",
    "an anthemic rock song about never giving up",
    "a punk rock song about hating Mondays",
    "a sad piano ballad about a love that ended",
    "a heartfelt acoustic ballad about coming home",
    "a ballad for my mother's 60th birthday",
    "a hip-hop track about chasing your dreams",
    "a confident rap song about working hard and getting paid",
    "a hip-hop song about growing up in a small city",
    "a sad country ballad about leaving home",
    "a country song about a small town and old friends",
    "an upbeat country song about a Friday night truck ride",
    "a laid-back lo-fi hip-hop song about a rainy afternoon",
    "a lo-fi chill song about studying late at night",
    "a lo-fi song about a lazy Sunday morning",
    "a soulful R&B love song",
    "a funky disco song about dancing all night",
)
SIMPLE_MODE_TAKES = 2


# --- Lyrics: their sections, and the variants' changes ---------------------------------------------

TAG = re.compile(r"^\[.*\]$")


@dataclass
class Section:
    """A run of sung lines and the bracketed lines before it: its name ([Chorus]) and any directions
    ([Synth arpeggio and drum beat]). Each line keeps its number in the lyrics, so a change can drop
    lines and leave the rest exactly as written."""
    tags: list[tuple[int, str]] = field(default_factory=list)
    lines: list[tuple[int, str]] = field(default_factory=list)

    @property
    def name(self) -> str:
        return self.tags[-1][1].strip("[] ") if self.tags else ""

    @property
    def is_chorus(self) -> bool:
        name = self.name.lower()
        return bool(re.search(r"\b(chorus|hook)\b", name)) and not re.search(r"\bpre[- ]?chorus\b", name)

    @property
    def is_outro(self) -> bool:
        return "outro" in self.name.lower()

    @property
    def words(self) -> tuple[tuple[str, ...], ...]:
        return tuple(tuple(tokens(text)) for _, text in self.lines)


def sections_of(lyrics: str) -> list[Section]:
    """The sections with sung lines, in order. Directions between sections go with the next one, and
    those after the last sung line ([Music fades out]) are left out."""
    sections = [Section()]
    for number, raw in enumerate(lyrics.splitlines()):
        line = raw.strip()
        if not line:
            continue
        if TAG.match(line):
            if sections[-1].lines:
                sections.append(Section())
            sections[-1].tags.append((number, line))
        else:
            sections[-1].lines.append((number, line))
    return [section for section in sections if section.lines]


CHORUSES_AT_MOST = 3
OUTRO_LINES = 2


def fewer_copies(lyrics: str) -> str:
    """Variant B: the lyrics with fewer copies of the same words, the rest exactly as written.
    1. A section other than a chorus or outro that repeats an earlier section's lines is dropped
       (the laptop test's bridge repeated verse 2).
    2. At most 3 choruses: the first two and the last are kept.
    3. An outro made only of chorus lines is cut to its first 2 lines."""
    sections = sections_of(lyrics)
    dropped: set[int] = set()

    def drop(section: Section, lines: list[tuple[int, str]] | None = None) -> None:
        if lines is None:  # the whole section: its name and lines; any directions before it stay
            dropped.update(number for number, _ in section.tags[-1:])
            lines = section.lines
        dropped.update(number for number, _ in lines)

    kept: list[Section] = []
    for section in sections:
        if not (section.is_chorus or section.is_outro) and any(section.words == earlier.words for earlier in kept):
            drop(section)
        else:
            kept.append(section)
    choruses = [section for section in kept if section.is_chorus]
    for section in choruses[CHORUSES_AT_MOST - 1:-1]:
        drop(section)
    chorus_lines = {line for section in choruses for line in section.words}
    for section in kept:
        if section.is_outro and len(section.lines) > OUTRO_LINES and set(section.words) <= chorus_lines:
            drop(section, section.lines[OUTRO_LINES:])
    kept_lines: list[str] = []
    for number, line in enumerate(lyrics.splitlines()):
        if number in dropped or (not line.strip() and (not kept_lines or not kept_lines[-1].strip())):
            continue  # a dropped line, or a blank line after another, as dropping a section leaves
        kept_lines.append(line)
    return "\n".join(kept_lines).strip()


def numbered_choruses(lyrics: str) -> str:
    """Variant F: each chorus's name numbered, so copies with the same words begin differently."""
    lines = lyrics.splitlines()
    for number, section in enumerate([section for section in sections_of(lyrics) if section.is_chorus], 1):
        lines[section.tags[-1][0]] = f"[{section.name} {number}]"
    return "\n".join(lines)


def sung_lines(lyrics: str) -> list[str]:
    return [text for section in sections_of(lyrics) for _, text in section.lines]


# From A's takes of the laptop test's song at 80 BPM (the default run, 2026-11-04): the first
# line came after about 4 bars (11.7–13.9 s), each line took a bar (median 0.95–0.99 bars between
# lines in a section), a new section about half a bar more, and about 4 bars followed the last line.
# Even so, 171 s left time over, which the model filled by singing lines again (40–50 lines sung for
# 41 written); B's 29 lines in 171 s stretched to 1.0–1.6 bars and looped the outro.
INTRO_BARS, BARS_PER_LINE, BARS_PER_SECTION_CHANGE, ENDING_BARS = 4, 1.0, 0.5, 4


def fitted_length(lyrics: str, bpm: int, time_signature: str) -> float:
    """Variants C, E, F: the seconds the lyrics take at the pace the model sang A at, so none are
    left over to fill by singing lines again."""
    sections = sections_of(lyrics)
    lines = sum(len(section.lines) for section in sections)
    bars = INTRO_BARS + lines * BARS_PER_LINE + (len(sections) - 1) * BARS_PER_SECTION_CHANGE + ENDING_BARS
    beats_per_bar = int(time_signature) if time_signature.isdigit() else 4
    return float(round(bars * beats_per_bar * 60 / bpm))


def app_length(suggested: float | None) -> float:
    """The length the app asks for, from the one Simple Mode suggests (acestep_engine.suggested_length)."""
    if not suggested or suggested <= 0:
        return DEFAULT_LENGTH_SECONDS
    shortest, longest = SUGGESTED_LENGTHS
    return float(min(max(suggested, shortest), longest))


def app_tempo(bpm: int | None) -> int | None:
    """The tempo the app sends: Simple Mode's half or double speeds brought into 60–200
    (song_text.plausible_bpm)."""
    if not bpm or bpm <= 0:
        return None
    while bpm < 60:
        bpm *= 2
    while bpm > 200:
        bpm //= 2
    return bpm


def loops(lyrics: str) -> bool:
    """Lyrics the app writes again (song_text.lyrics_problem's "repetitive"): a line four times in a
    row, or fewer than 4 in 10 lines different."""
    lines = [line.strip().lower() for line in lyrics.splitlines() if line.strip() and not line.strip().startswith("[")]
    run = longest = 1
    for previous, line in zip(lines, lines[1:]):
        run = run + 1 if line == previous else 1
        longest = max(longest, run)
    return longest >= 4 or (len(lines) >= 6 and len(set(lines)) / len(lines) < 0.4)


def variant_song(variant: str) -> dict:
    lyrics = fewer_copies(OWNER_SONG["lyrics"]) if variant in {"B", "C", "F", "H"} else OWNER_SONG["lyrics"]
    if variant == "F":
        lyrics = numbered_choruses(lyrics)
    if variant in {"C", "E", "F"}:
        length = fitted_length(lyrics, OWNER_SONG["bpm"], OWNER_SONG["time_signature"])
    elif variant in {"G", "H"}:
        length = float(SUGGESTED_LENGTHS[1])
    else:
        length = float(OWNER_SONG["length"])
    steps = 16 if variant == "D" else SOUND_MODEL_STEPS
    return {"lyrics": lyrics, "length": length, "steps": steps}


def study_plan(variants: list[str], seeds: list[int], simple_mode: bool) -> dict:
    unknown = [variant for variant in variants if variant not in VARIANTS]
    if unknown:
        raise SystemExit(f"Unknown variants {unknown}; known: {', '.join(VARIANTS)}")
    songs = [{"name": f"{variant}-{seed}", "variant": variant, "seed": seed, **variant_song(variant)}
             for variant in variants for seed in seeds]
    return {key: OWNER_SONG[key] for key in ("caption", "bpm", "key", "time_signature", "language")} | {
        "songs": songs, "simple_mode": list(SIMPLE_MODE_IDEAS) if simple_mode else [], "simple_mode_takes": SIMPLE_MODE_TAKES}


# --- Measuring: which written lines Whisper heard, how often ---------------------------------------

# The matcher is the engine's own (music_engine/lyrics_heard.py), so the check and the app's check of
# every take judge a line the same way.
from music_engine.lyrics_heard import Visit, heard_words, is_sung, tokens, visits  # noqa: E402


def measure(lyrics: str, transcript: dict, ace_step_lines: list[dict] | None = None) -> dict:
    """How much of the written lyrics Whisper heard. Lines with the same words (the chorus's, a
    copied verse's) are counted together: written 5 times and sung 4 is one line skipped, whichever
    copy it was."""
    sections = sections_of(lyrics)
    written = [(index, text) for index, section in enumerate(sections) for _, text in section.lines]
    lines = [tokens(text) for _, text in written]
    found = visits(lines, heard_words(transcript))
    same_words: dict[tuple[str, ...], dict] = {}
    for index, words in enumerate(lines):
        if words:
            entry = same_words.setdefault(tuple(words), {"text": written[index][1], "written": 0, "passes": []})
            entry["written"] += 1
    for visit in found:
        same_words[tuple(lines[visit.line])]["passes"].append(visit.matched)
    per_line, words_written, words_heard, skipped, repeated = [], 0, 0, 0, 0
    times_sung: dict[tuple[str, ...], int] = {}
    for words, entry in same_words.items():
        sung = sum(2 * matched > len(words) for matched in entry["passes"])
        best = sorted(entry["passes"], reverse=True)[:entry["written"]]  # repeats don't add words heard
        words_written += entry["written"] * len(words)
        words_heard += sum(best)
        skipped += max(0, entry["written"] - sung)
        repeated += max(0, sung - entry["written"])
        times_sung[words] = sung
        per_line.append({"text": entry["text"], "written": entry["written"], "sung": sung,
                         "words_heard": f"{max(entry['passes'], default=0)}/{len(words)}"})
    sung_visits = [visit for visit in found if is_sung(visit, lines[visit.line])]
    times = [time for visit in sung_visits for time in visit.times]
    # Measures that don't depend on how many copies were written, so lyrics with fewer copies compare
    # fairly: in A a skipped verse 2 still had its copy, the bridge, to be sung.
    best_heard = sum(max(entry["passes"], default=0) for entry in same_words.values())
    return {
        "lines_written": len(lines), "words_written": words_written,
        "words_heard": round(words_heard / words_written, 3) if words_written else None,
        "lines_skipped": skipped, "lines_repeated": repeated,
        "distinct_lines": len(same_words),
        "distinct_never_sung": sum(sung == 0 for sung in times_sung.values()),
        "best_pass_words_heard": round(best_heard / sum(len(words) for words in same_words), 3) if same_words else None,
        "sections_lost": [section.name for section in sections
                          if all(times_sung.get(tuple(tokens(text)), 0) == 0 for _, text in section.lines)],
        "sung_order": sung_order(sections, written, lines, found),
        "singing_seconds": [round(min(times), 1), round(max(times), 1)] if times else None,
        # Where each sung pass began, for fitting a length to the lines (fitted_length).
        "line_starts": [{"line": visit.line, "section": sections[written[visit.line][0]].name,
                         "start": round(visit.times[0], 2)} for visit in sung_visits],
        "ace_step_times_within_2s": ace_step_agreement(ace_step_lines, lines, sung_visits),
        "lines": per_line,
    }


def sung_order(sections: list[Section], written: list[tuple[int, str]], lines: list[list[str]],
               found: list[Visit]) -> str:
    """The sections in the order sung, with how many of their lines were sung when not all."""
    passes: list[list] = []  # [section, lines passed, lines sung]
    for visit in found:
        section = written[visit.line][0]
        if not passes or passes[-1][0] != section or visit.line <= passes[-1][3]:
            passes.append([section, 0, 0, visit.line])
        passes[-1][1] += 1
        passes[-1][2] += is_sung(visit, lines[visit.line])
        passes[-1][3] = visit.line
    shown = []
    for section, _, sung, _ in passes:
        if sung:
            total = len(sections[section].lines)
            shown.append(sections[section].name + ("" if sung == total else f" {sung}/{total}"))
    return " · ".join(shown)


def ace_step_agreement(ace_step_lines: list[dict] | None, lines: list[list[str]], sung_visits: list[Visit]) -> float | None:
    """The share of sung lines whose time from ACE-Step (what the app lights) starts within 2 s of
    where Whisper heard the line first."""
    if not ace_step_lines or len(ace_step_lines) != len(lines):
        return None
    first_heard: dict[int, float] = {}
    for visit in sung_visits:
        first_heard.setdefault(visit.line, visit.times[0])
    if not first_heard:
        return None
    close = sum(abs(ace_step_lines[line]["start"] - start) <= 2 for line, start in first_heard.items())
    return round(close / len(first_heard), 2)


# --- Simple Mode: how often its lyrics are shaped like the laptop test's song -----------------------

def lyric_shape(lyrics: str, suggested_length: float | None) -> dict:
    sections = sections_of(lyrics)
    choruses = [section for section in sections if section.is_chorus]
    chorus_lines = {line for section in choruses for line in section.words}
    earlier: list[tuple] = []
    copied = 0
    for section in sections:
        if not (section.is_chorus or section.is_outro) and section.words in earlier:
            copied += 1
        earlier.append(section.words)
    length = app_length(suggested_length)
    lines = sum(len(section.lines) for section in sections)
    return {
        "lines": lines,
        "app_length": length,
        "lines_per_minute": round(lines / (length / 60), 1),
        "choruses": len(choruses),
        "chorus_copies": sum(section.words == choruses[0].words for section in sections) if choruses else 0,
        "copied_sections": copied,
        "outro_repeats_chorus": any(section.is_outro and set(section.words) <= chorus_lines and len(section.lines) > OUTRO_LINES
                                    for section in sections),
        "lines_after_fewer_copies": len(sung_lines(fewer_copies(lyrics))),
    }


# --- Reports ---------------------------------------------------------------------------------------

def spread(values: list[float], unit: str = "", digits: int = 1) -> str:
    """The mean, and the range when the values differ."""
    if not values:
        return "–"
    form = f"{{:.{digits}f}}{unit}"
    middle = form.format(statistics.mean(values))
    return f"{middle} ({form.format(min(values))}–{form.format(max(values))})" if min(values) != max(values) else middle


def simple_mode_report(runs: list[tuple[dict, dict]]) -> list[str]:
    """How Simple Mode's lyrics are shaped, as the app would send them: its first take, or its second
    when the first loops (acestep_engine._write_text writes twice at most, and sings the second)."""
    takes = [sample for plan, made in runs for sample in made.get("simple_mode", []) if sample.get("success")]
    if not takes:
        return []
    by_idea: dict[str, list[dict]] = {}
    for sample in takes:
        by_idea.setdefault(sample["idea"], []).append(sample)
    sent = [first if not loops(first["lyrics"]) or len(rest) == 0 else rest[0]
            for first, *rest in by_idea.values()]
    shapes = [sample | lyric_shape(sample["lyrics"], sample["duration"]) for sample in sent]
    count = len(shapes)

    def share(test) -> str:
        hits = sum(bool(test(shape)) for shape in shapes)
        return f"{hits} of {count} ({100 * hits / count:.0f}%)"

    def middle(key: str, digits: int = 0) -> str:
        values = [shape[key] for shape in shapes]
        return f"median {statistics.median(values):.{digits}f} ({min(values):.{digits}f}–{max(values):.{digits}f})"

    owner = lyric_shape(OWNER_SONG["lyrics"], OWNER_SONG["length"])
    tempos = [app_tempo(shape["bpm"]) for shape in shapes if app_tempo(shape["bpm"])]
    return ["", f"## Simple Mode ({TEXT_MODEL}, temperature {TEXT_TEMPERATURE}, English locked): {len(by_idea)} ideas, "
            f"{len(takes)} takes; {sum(loops(sample['lyrics']) for sample in takes)} takes looped, which the app writes again; "
            f"below, the {count} lyrics the app would sing",
            f"a section (not a chorus or outro) repeating an earlier one: {share(lambda shape: shape['copied_sections'])}",
            f"more than {CHORUSES_AT_MOST} choruses: {share(lambda shape: shape['choruses'] > CHORUSES_AT_MOST)}; "
            f"more than {CHORUSES_AT_MOST} copies of the chorus, the outro's included: "
            f"{share(lambda shape: shape['chorus_copies'] > CHORUSES_AT_MOST)}",
            f"an outro of chorus lines only, over {OUTRO_LINES} lines: {share(lambda shape: shape['outro_repeats_chorus'])}",
            f"any of these (what fewer_copies changes): {share(lambda shape: shape['lines_after_fewer_copies'] < shape['lines'])}",
            f"sung lines: {middle('lines')}; after fewer_copies {middle('lines_after_fewer_copies')}",
            f"sung lines per minute of the app's length: {middle('lines_per_minute', 1)}; the laptop test's song "
            f"{owner['lines_per_minute']}",
            f"lengths: {middle('app_length')} s; tempos as the app sends them: median {statistics.median(tempos):.0f} BPM "
            f"({min(tempos)}–{max(tempos)})"]


def transcript_text(transcript: dict) -> str:
    return "\n".join(f"[{segment['start']:6.1f}–{segment['end']:6.1f}] {segment['text'].strip()}"
                     for segment in transcript["segments"]) + "\n"


def ace_step_examples_pace() -> str:
    """Sung lines per minute in ACE-Step's own English example songs, read from the archive the app
    carries: what its sound model is shown to handle."""
    import tarfile

    archive = ENGINE.parent / "local" / "ace-step" / "ace-step.tar.gz"
    if not archive.exists():
        return "ACE-Step's examples: archive not on this computer"
    paces, copies = [], []
    with tarfile.open(archive) as source:
        for member in source:
            if "/examples/text2music/" not in member.name or not member.name.endswith(".json"):
                continue
            example = json.loads(source.extractfile(member).read())
            lyrics, seconds = example.get("lyrics") or "", example.get("duration")
            if example.get("language", "en") != "en" or not seconds or not sung_lines(lyrics) or "[Instrumental]" in lyrics:
                continue
            shape = lyric_shape(lyrics, seconds)
            paces.append(len(sung_lines(lyrics)) / (seconds / 60))
            copies.append(shape["chorus_copies"])
    return (f"ACE-Step's own {len(paces)} English example songs: median {statistics.median(paces):.1f} sung lines "
            f"a minute ({min(paces):.1f}–{max(paces):.1f}); chorus copies at most {max(copies)}")


def write_summary(folder: Path, also: list[Path] = ()) -> str:
    """Measures every take in folder, and in the earlier runs in also for the tables, and writes
    results.json, summary.txt and each take's transcript as text into folder."""
    takes, runs = [], []
    for run in [folder, *also]:
        plan = json.loads((run / "plan.json").read_text())
        made_file = run / "made.json"
        made = json.loads(made_file.read_text()) if made_file.exists() else {"songs": [], "simple_mode": []}
        runs.append((plan, made))
        card = made.get("computer", {}).get("card", "?")
        made_songs = {song["name"]: song for song in made["songs"]}
        for song in plan["songs"]:
            # The same take again: on one kind of card a seed and its words make the same song, byte for
            # byte; on another (Modal's A10G requests ran on an A10G, then an A10) a different one.
            if any(take["name"] == song["name"] and take["card"] == card for take in takes):
                continue
            heard_file = run / f"{song['name']}.whisper.json"
            made_song = made_songs.get(song["name"], {})
            take = {"run": run.name, "card": card,
                    **{key: song[key] for key in ("name", "variant", "seed", "length", "steps")},
                    "made": made_song.get("error") or ("yes" if made_song else "no")}
            if heard_file.exists():
                transcript = json.loads(heard_file.read_text())
                if run == folder:
                    (run / f"{song['name']}.transcript.txt").write_text(transcript_text(transcript))
                take |= measure(song["lyrics"], transcript, made_song.get("ace_step_lines"))
                take["seconds_to_make"] = made_song.get("seconds")
            takes.append(take)
    (folder / "results.json").write_text(json.dumps(takes, indent=1, ensure_ascii=False))
    measured = [take for take in takes if "words_heard" in take]
    report = [f"Lyrics sung: the laptop test's song of 2026-11-04 made again ({folder.name}"
              + (f", with {', '.join(run.name for run in also)}" if also else "")
              + f"; {datetime.fromtimestamp((folder / 'plan.json').stat().st_mtime):%Y-%m-%d %H:%M})",
              f"Heard by Whisper {WHISPER_MODEL}; a line is sung when more than half its words are heard in order. "
              "Each cell: mean (range) over the takes.",
              "- never sung: of the song's 17 different lines (the same in every variant), those not sung even once",
              "- sections lost: takes in which every line of a section went unsung, copies included",
              "- best words: of each different line's words, the most heard in one pass",
              "- skipped and repeated: lines sung fewer or more times than written, copies counted together (a "
              "chorus written 5 times and sung 4 is 5 lines skipped), so they depend on how many copies were sent",
              "- ACE-Step ±2 s: sung lines whose ACE-Step time (what the app lights) starts within 2 s of Whisper's",
              "",
              f"{'':9}{'takes':>5}{'lines':>6}{'length':>8}  {'never sung':<14}{'sections lost':<15}{'best words':<16}"
              f"{'skipped':<16}{'repeated':<16}{'ACE-Step ±2 s':<16}"]
    for variant in VARIANTS:
        for card in sorted({take["card"] for take in measured}, reverse=True):
            mine = [take for take in measured if take["variant"] == variant and take["card"] == card]
            if not mine:
                continue
            lost = f"{sum(bool(take['sections_lost']) for take in mine)} of {len(mine)}"
            report.append(
                f"{variant} {card.removeprefix('NVIDIA '):<6}{len(mine):>6}{mine[0]['lines_written']:>6}"
                f"{spread([take['length'] for take in mine], ' s', 0):>8}  "
                f"{spread([take['distinct_never_sung'] for take in mine]):<14}"
                f"{lost:<15}"
                f"{spread([100 * take['best_pass_words_heard'] for take in mine], '%', 0):<16}"
                f"{spread([take['lines_skipped'] for take in mine]):<16}"
                f"{spread([take['lines_repeated'] for take in mine]):<16}"
                f"{spread([100 * take['ace_step_times_within_2s'] for take in mine if take['ace_step_times_within_2s'] is not None], '%', 0):<16}")
    report += ["", *(f"{variant}: {description}; seeds {', '.join(sorted({str(take['seed']) for take in measured if take['variant'] == variant}))}"
                     for variant, description in VARIANTS.items() if any(take["variant"] == variant for take in measured))]
    for take in takes:
        report += ["", f"## {take['name']} ({take['run']}, {take['card']}): {take['length']:.0f} s, {take['steps']} steps asked"]
        if "words_heard" not in take:
            report.append(f"not heard (made: {take['made']})")
            continue
        report += [f"never sung {take['distinct_never_sung']} of {take['distinct_lines']} lines"
                   + (f" ({', '.join(take['sections_lost'])} lost)" if take["sections_lost"] else "")
                   + f", best words {100 * take['best_pass_words_heard']:.0f}%, lines skipped {take['lines_skipped']}, "
                   f"repeated {take['lines_repeated']}; singing {take['singing_seconds']} s; made in {take.get('seconds_to_make')} s",
                   f"sung: {take['sung_order']}"]
        report += [f"  written {line['written']}× sung {line['sung']}× ({line['words_heard']} words): {line['text']}"
                   for line in take["lines"] if line["sung"] != line["written"]]
    report += simple_mode_report(runs)
    report.append(ace_step_examples_pace())
    text = "\n".join(report) + "\n"
    (folder / "summary.txt").write_text(text)
    return text


# --- On the card: making and hearing, run by the engine's own Python --------------------------------

def download_models(models: Path) -> None:
    """The app's models at the app's revisions (music_engine/models.py), without the big text model."""
    from acestep import model_downloader
    from huggingface_hub import snapshot_download

    if BIG_TEXT_MODEL in model_downloader.MAIN_MODEL_COMPONENTS:  # else ACE-Step's check fetches it
        model_downloader.MAIN_MODEL_COMPONENTS.remove(BIG_TEXT_MODEL)
    snapshot_download(repo_id="ACE-Music/Ace-Step1.5", revision=PINNED_MODELS["ACE-Music/Ace-Step1.5"],
                      local_dir=str(models), ignore_patterns=[f"{BIG_TEXT_MODEL}/*"])
    snapshot_download(repo_id=f"ACE-Music/{TEXT_MODEL}", revision=PINNED_MODELS[f"ACE-Music/{TEXT_MODEL}"],
                      local_dir=str(models / TEXT_MODEL))


def make(plan_file: Path) -> None:
    """Every song in the plan, with the settings the engine picks for this card
    (acestep_engine.read_computer, computer.settings_for), and Simple Mode's lyrics for its ideas."""
    import os
    import shutil
    import time

    import acestep
    import torch
    from acestep.gpu_config import get_gpu_config, resolve_lm_backend, set_global_gpu_config
    from acestep.handler import AceStepHandler
    from acestep.inference import GenerationConfig, GenerationParams, create_sample, generate_music
    from acestep.llm_inference import LLMHandler

    plan = json.loads(plan_file.read_text())
    out = plan_file.parent
    models = Path(os.environ["ACESTEP_CHECKPOINTS_DIR"])
    download_models(models)
    gpu = get_gpu_config()
    set_global_gpu_config(gpu)
    keep_on_card = gpu.gpu_memory_gb >= KEEP_MODELS_ON_CARD_FROM_GB
    settings = {"offload_to_cpu": gpu.offload_to_cpu_default and not keep_on_card,
                "offload_dit_to_cpu": gpu.offload_dit_to_cpu_default and not keep_on_card,
                "compile_model": gpu.compile_model_default,
                "quantization": "int8_weight_only" if gpu.quantization_default else None}
    sound = AceStepHandler()
    status, ok = sound.initialize_service(project_root=str(Path(acestep.__file__).resolve().parent.parent),
                                          config_path=SOUND_MODEL, device="auto",
                                          use_flash_attention=sound.is_flash_attention_available("auto"), **settings)
    if not ok:
        raise SystemExit(f"sound_model_failed {status}")
    record = {"computer": {"card": torch.cuda.get_device_name(0), "memory_gb": round(gpu.gpu_memory_gb, 1),
                           "tier": gpu.tier, **settings}, "songs": [], "simple_mode": []}
    made_file = out / "made.json"

    if plan["simple_mode"]:
        text = LLMHandler()
        status, ok = text.initialize(checkpoint_dir=str(models), lm_model_path=TEXT_MODEL,
                                     backend=resolve_lm_backend(gpu.recommended_backend, gpu),
                                     device="auto" if gpu.available_lm_models else "cpu",
                                     offload_to_cpu=settings["offload_to_cpu"])
        if not ok:
            raise SystemExit(f"text_model_failed {status}")
        for idea in plan["simple_mode"]:
            for _ in range(plan["simple_mode_takes"]):
                sample = create_sample(text, query=idea, instrumental=False, vocal_language=plan["language"],
                                       temperature=TEXT_TEMPERATURE)
                record["simple_mode"].append({"idea": idea, "success": sample.success, "error": sample.error,
                                              "bpm": sample.bpm, "duration": sample.duration, "key": sample.keyscale,
                                              "language": sample.language, "caption": sample.caption,
                                              "lyrics": sample.lyrics})
        made_file.write_text(json.dumps(record, indent=1, ensure_ascii=False))

    for song in plan["songs"]:
        started = time.perf_counter()
        params = GenerationParams(caption=plan["caption"], lyrics=song["lyrics"], instrumental=False,
                                  vocal_language=plan["language"], bpm=plan["bpm"], keyscale=plan["key"],
                                  timesignature=plan["time_signature"], duration=song["length"],
                                  inference_steps=song["steps"], seed=song["seed"], thinking=False,
                                  use_cot_metas=False, use_cot_caption=False, use_cot_language=False)
        config = GenerationConfig(batch_size=1, use_random_seed=False, seeds=[song["seed"]], audio_format="flac")
        workspace = out / f".making-{song['name']}"
        entry = {"name": song["name"]}
        try:
            result = generate_music(sound, None, params, config, save_dir=str(workspace))
            if not result.success:
                raise RuntimeError(result.error)
            os.replace(result.audios[0]["path"], out / f"{song['name']}.flac")
            entry["seconds"] = round(time.perf_counter() - started, 1)
        except Exception as error:  # one take failing still leaves the others to hear
            print(f"take_failed {song['name']} {type(error).__name__}: {error}", file=sys.stderr, flush=True)
            entry["error"] = f"{type(error).__name__}: {error}"
        finally:
            shutil.rmtree(workspace, ignore_errors=True)
        if "error" not in entry:
            try:  # extra, as in the engine: never worth losing the take over
                entry["ace_step_lines"] = ace_step_line_times(sound, result.extra_outputs, song, plan["language"])
            except Exception as error:
                print(f"line_timing_failed {song['name']} {type(error).__name__}: {error}", file=sys.stderr, flush=True)
        record["songs"].append(entry)
        made_file.write_text(json.dumps(record, indent=1, ensure_ascii=False))


def ace_step_line_times(sound, made: dict, song: dict, language: str) -> list[dict] | None:
    """When ACE-Step says each sung line is sung, as the engine asks it (acestep_engine._line_times),
    before the engine's believability checks."""
    timing = sound.get_lyric_timestamp(
        pred_latent=made["pred_latents"][:1], encoder_hidden_states=made["encoder_hidden_states"][:1],
        encoder_attention_mask=made["encoder_attention_mask"][:1], context_latents=made["context_latents"][:1],
        lyric_token_ids=made["lyric_token_idss"][:1], total_duration_seconds=float(song["length"]),
        vocal_language=language, inference_steps=song["steps"], seed=42)
    if not timing.get("success"):
        return None
    return [{"text": line.text, "start": round(line.start, 2), "end": round(line.end, 2)}
            for line in timing["sentence_timestamps"] if line.text and not line.text.startswith("[")]


def hear(plan_file: Path) -> None:
    """Whisper's words, with times, for every take made: read as check_line_timing.py reads them."""
    import soundfile
    import torch
    import torchaudio
    import whisper

    plan = json.loads(plan_file.read_text())
    out = plan_file.parent
    model = whisper.load_model(WHISPER_MODEL)
    for song in plan["songs"]:
        audio = out / f"{song['name']}.flac"
        if not audio.exists():
            continue
        samples, rate = soundfile.read(str(audio), dtype="float32", always_2d=True)
        mono = torchaudio.functional.resample(torch.from_numpy(samples.mean(axis=1)), rate, whisper.audio.SAMPLE_RATE)
        # Each half minute heard afresh: carried over, Whisper can loop a line into the next window,
        # which would read as a line sung twice.
        result = model.transcribe(mono.numpy(), language=plan["language"], word_timestamps=True,
                                  condition_on_previous_text=False)
        segments = [{"start": float(segment["start"]), "end": float(segment["end"]), "text": segment["text"],
                     "words": [{"word": word["word"], "start": float(word["start"]), "end": float(word["end"]),
                                "probability": round(float(word["probability"]), 3)} for word in segment.get("words", [])]}
                    for segment in result["segments"]]
        (out / f"{song['name']}.whisper.json").write_text(
            json.dumps({"text": result["text"], "segments": segments}, indent=1, ensure_ascii=False))


if __name__ == "__main__" and sys.argv[1:2] in (["--make"], ["--hear"], ["--measure"]):
    if sys.argv[1] == "--make":
        make(Path(sys.argv[2]))
    elif sys.argv[1] == "--hear":
        hear(Path(sys.argv[2]))
    else:
        print(write_summary(Path(sys.argv[2]), [Path(path) for path in sys.argv[3:]]))
    sys.exit(0)


# --- On Modal: check_on_modal.py's machine, install and environment ---------------------------------

import modal  # noqa: E402  (not in the engine's Python, which runs only the parts above)

sys.path[:0] = [str(ENGINE), "/root/engine"]
import check_on_modal  # noqa: E402

app = modal.App("music-lyrics-check", image=check_on_modal.image)
OUT = Path("/root/lyrics-check")


@app.function(gpu="A10G", cpu=check_on_modal.CPU_CORES, memory=16 * 1024, timeout=60 * 60)
def study(plan: dict) -> dict:
    environment = check_on_modal._environment()
    installed = check_on_modal._install(environment)
    if "failed" in installed:
        return {"failed": installed, "files": {}}
    environment["ACESTEP_CHECKPOINTS_DIR"] = str(check_on_modal.MUSIC / "models")
    OUT.mkdir(parents=True, exist_ok=True)
    plan_file = OUT / "plan.json"
    plan_file.write_text(json.dumps(plan, ensure_ascii=False))
    script = "/root/engine/check_lyrics_sung.py"
    with open(OUT / "make.log", "w") as log:
        subprocess.run([installed["python"], script, "--make", str(plan_file)], cwd=installed["ace_step"],
                       stdout=log, stderr=subprocess.STDOUT, env=environment)
    if any(OUT.glob("*.flac")):
        with open(OUT / "hear.log", "w") as log:
            # Whisper only now, after the songs are made, so it can't change them (check_on_modal._line_timing).
            whisper = subprocess.run(["uv", "pip", "install", "--python", installed["python"], "openai-whisper"],
                                     stdout=log, stderr=subprocess.STDOUT, env=environment)
            if whisper.returncode == 0:
                subprocess.run([installed["python"], script, "--hear", str(plan_file)], cwd=installed["ace_step"],
                               stdout=log, stderr=subprocess.STDOUT, env=environment)
    return {"files": {path.name: path.read_bytes() for path in OUT.iterdir() if path.is_file()}}


@app.local_entrypoint()
def main(variants: str = "A,B,D", seeds: str = ",".join(map(str, SEEDS)), simple_mode: bool = False,
         run: str = "owner-song", gpu: str = "A10G", compare_with: str = ""):
    import card_runs  # here only: the card's machine needs no copy of it

    card_runs.allow("check_lyrics_sung.py")
    plan = study_plan([variant.strip().upper() for variant in variants.split(",") if variant.strip()],
                      [int(seed) for seed in seeds.split(",")], simple_mode)
    result = study.with_options(gpu=gpu).remote(plan)
    folder = check_on_modal.fresh_folder(LYRICS_CHECK / run)
    for name, data in result["files"].items():
        (folder / name).write_bytes(data)
    if "failed" in result:
        (folder / "install-failed.json").write_text(json.dumps(result["failed"], indent=1))
        print(f"Install failed: {folder / 'install-failed.json'}")
        return
    if not (folder / "plan.json").exists():
        (folder / "plan.json").write_text(json.dumps(plan, ensure_ascii=False))
    earlier = [LYRICS_CHECK / name for name in compare_with.split(",") if name]
    print(write_summary(folder, earlier))
    print(f"Takes, transcripts, results and summary: {folder}")
