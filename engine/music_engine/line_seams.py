"""Fix this line's measures, the one place they're kept (set from run 4's measurements): whether a candidate for a
skipped line would be heard as a patch, judged against
its own take, every number set beside what the take itself does, the take's 90th percentile the line a seam stays
inside. The engine's Fix this line runs them on every candidate; engine/measure_line_seams.py and check_own_copy.py
ran them on the card runs that set them, and engine/check_redo_splices.py measures redone parts with their basics.
Frozen as of commit 0f3a37e: the songs after that are the held-out test (gate 2, 2026-11-18).

The basics (a frame's spectrum, its bands, a color jump, a level, onsets) come first; then the seams' measures and the
take's own spread; then the fine-tune and the verdict; then the take's own sung copy as a candidate.
"""
from __future__ import annotations

import re
import statistics
from pathlib import Path

import numpy
import soundfile

FRAME, HOP = 2048, 512


BANDS = numpy.geomspace(40, 16000, 49)  # 48 bands, evenly spaced in pitch


SIDE, GUARD = 0.5, 0.1  # seconds compared on each side of an edge, and left out at the edge itself


KICK, HATS = (40, 150), (6000, 12000)


LOUDNESS_SIDE = 1.5


def mono(file: Path) -> tuple[numpy.ndarray, int]:
    samples, rate = soundfile.read(str(file), dtype="float32", always_2d=True)
    return samples.mean(axis=1), rate


def band_energies(samples: numpy.ndarray, rate: int) -> numpy.ndarray:
    """Frames × 48 band energies in decibels."""
    window = numpy.hanning(FRAME).astype(numpy.float32)
    count = 1 + max(0, (len(samples) - FRAME) // HOP)
    frames = numpy.lib.stride_tricks.sliding_window_view(samples, FRAME)[::HOP][:count] * window
    power = numpy.abs(numpy.fft.rfft(frames, axis=1)) ** 2
    frequencies = numpy.fft.rfftfreq(FRAME, 1 / rate)
    edges = numpy.searchsorted(frequencies, BANDS)
    bands = numpy.stack([power[:, low:max(high, low + 1)].sum(axis=1) for low, high in zip(edges, edges[1:])], axis=1)
    return 10 * numpy.log10(bands + 1e-10)


def frame_at(seconds: float, rate: int) -> int:
    return int(seconds * rate / HOP)


def jump(bands: numpy.ndarray, at: float, rate: int) -> float | None:
    """How much the sound's color changes across a moment: the mean band difference, in dB, between the
    half seconds either side of it (a tenth of a second at the edge left out), each side's own average
    level taken out first, so a change of loudness, measured on its own, isn't counted twice."""
    before = bands[frame_at(at - SIDE - GUARD, rate):frame_at(at - GUARD, rate)]
    after = bands[frame_at(at + GUARD, rate):frame_at(at + GUARD + SIDE, rate)]
    if len(before) < 4 or len(after) < 4:
        return None
    shape_before, shape_after = before.mean(axis=0), after.mean(axis=0)
    return float(numpy.mean(numpy.abs((shape_before - shape_before.mean()) - (shape_after - shape_after.mean()))))


def level(samples: numpy.ndarray, rate: int, start: float, end: float) -> float:
    piece = samples[max(0, int(start * rate)):max(0, int(end * rate))]
    return float(20 * numpy.log10(numpy.sqrt(numpy.mean(piece ** 2)) + 1e-9)) if piece.size else float("nan")


def onsets(samples: numpy.ndarray, rate: int, band: tuple[int, int]) -> numpy.ndarray:
    """The onset strength in one band: how much its energy rises frame to frame."""
    window = numpy.hanning(FRAME).astype(numpy.float32)
    count = 1 + max(0, (len(samples) - FRAME) // HOP)
    frames = numpy.lib.stride_tricks.sliding_window_view(samples, FRAME)[::HOP][:count] * window
    power = numpy.abs(numpy.fft.rfft(frames, axis=1)) ** 2
    frequencies = numpy.fft.rfftfreq(FRAME, 1 / rate)
    energy = numpy.log10(power[:, (frequencies >= band[0]) & (frequencies < band[1])].sum(axis=1) + 1e-10)
    return numpy.maximum(numpy.diff(energy, prepend=energy[:1]), 0)


def correlation(first: numpy.ndarray, second: numpy.ndarray) -> float | None:
    if len(first) < 8 or first.std() == 0 or second.std() == 0:
        return None
    return float(numpy.corrcoef(first, second)[0, 1])


VOICE = (300.0, 3400.0)  # where a singing voice's character sits


CEPSTRA = 13


NEIGHBOURS = 2  # the lines each side that must still be heard


LARGEST_DRIFT_MS = 20.0  # the brief's: the drums more than this from the take's own and the beat moved


DRIFT_SEARCH_MS = 80.0


DRIFT_HOP = 128  # 2.7 ms at 48 kHz: the 20 ms bar judged in steps much finer than a frame (10.7 ms, run 4's)


NEAREST = 4  # how far either side the singer and key look for a sung line to compare with


CLICK_SIDE = 0.03  # seconds each side of a seam searched for a click


QUIET_SEARCH = 0.15  # the fine-tune moves an edge to the quietest 10 ms within this


FADES = (0.01, 0.02, 0.04, 0.08)  # the crossfades the fine-tune chooses from, the brief's 10 to 80 ms


PERCENTILE = 90  # a seam must stay inside the take's own 90th percentile


def spectrum(samples: numpy.ndarray) -> tuple[numpy.ndarray, numpy.ndarray]:
    """Frames × power, and the frequency of each bin."""
    if len(samples) < FRAME:  # shorter than a frame (a line timed past a take's end): no frames, rather than a crash
        return numpy.zeros((0, FRAME // 2 + 1), dtype=numpy.float32), numpy.fft.rfftfreq(FRAME, 1)
    window = numpy.hanning(FRAME).astype(numpy.float32)
    count = 1 + max(0, (len(samples) - FRAME) // HOP)
    frames = numpy.lib.stride_tricks.sliding_window_view(samples, FRAME)[::HOP][:count] * window
    return numpy.abs(numpy.fft.rfft(frames, axis=1)) ** 2, numpy.fft.rfftfreq(FRAME, 1)


def flux(samples: numpy.ndarray) -> numpy.ndarray:
    """How much the sound changes frame to frame (log spectrum, rises only): a click is a spike in it."""
    power, _ = spectrum(samples)
    logs = numpy.log10(power + 1e-10)
    return numpy.maximum(numpy.diff(logs, axis=0, prepend=logs[:1]), 0).mean(axis=1)


def voice_cepstrum(samples: numpy.ndarray, rate: int) -> numpy.ndarray | None:
    """The voice band's average cepstrum (its shape, loudness left out): a stand-in for who's singing."""
    if len(samples) < FRAME * 4:
        return None
    power, frequencies = spectrum(samples)
    frequencies = frequencies * rate
    band = power[:, (frequencies >= VOICE[0]) & (frequencies < VOICE[1])]
    edges = numpy.linspace(0, band.shape[1], 25).astype(int)
    bands = numpy.stack([band[:, low:max(high, low + 1)].sum(axis=1) for low, high in zip(edges, edges[1:])], axis=1)
    logs = numpy.log10(bands + 1e-10)
    count = logs.shape[1]
    basis = numpy.cos(numpy.pi / count * (numpy.arange(count)[None, :] + 0.5) * numpy.arange(1, CEPSTRA + 1)[:, None])
    return (logs @ basis.T).mean(axis=0)


def chroma(samples: numpy.ndarray, rate: int) -> numpy.ndarray | None:
    """The twelve pitch classes' share of the sound between 80 Hz and 2 kHz: what key and notes a stretch is in."""
    if len(samples) < FRAME * 4:
        return None
    power, frequencies = spectrum(samples)
    frequencies = frequencies * rate
    usable = (frequencies >= 80) & (frequencies < 2000)
    classes = (numpy.round(12 * numpy.log2(frequencies[usable] / 440.0)) % 12).astype(int)
    totals = numpy.bincount(classes, weights=power[:, usable].sum(axis=0), minlength=12)
    return totals / (totals.sum() + 1e-12)


def kick_onsets(samples: numpy.ndarray, rate: int) -> numpy.ndarray:
    """The kick band's onset strength in steps of DRIFT_HOP, for timing the drums finer than a frame."""
    window = numpy.hanning(FRAME).astype(numpy.float32)
    count = 1 + max(0, (len(samples) - FRAME) // DRIFT_HOP)
    frames = numpy.lib.stride_tricks.sliding_window_view(samples, FRAME)[::DRIFT_HOP][:count] * window
    power = numpy.abs(numpy.fft.rfft(frames, axis=1)) ** 2
    frequencies = numpy.fft.rfftfreq(FRAME, 1 / rate)
    energy = numpy.log10(power[:, (frequencies >= KICK[0]) & (frequencies < KICK[1])].sum(axis=1) + 1e-10)
    return numpy.maximum(numpy.diff(energy, prepend=energy[:1]), 0)


def drift_ms(original: numpy.ndarray, redo: numpy.ndarray, rate: int, start: float, end: float) -> float | None:
    """How far the redo's drums sit from the take's inside the stretch: the lag that lines their onsets up best."""
    inside = slice(int(start * rate / DRIFT_HOP), int(end * rate / DRIFT_HOP))
    first, last = max(0, int(start * rate) - FRAME), int(end * rate) + FRAME  # only the stretch's onsets are computed
    offset = first // DRIFT_HOP
    was = kick_onsets(original[first:last], rate)[inside.start - offset:inside.stop - offset]
    made = kick_onsets(redo[first:last], rate)[inside.start - offset:inside.stop - offset]
    if len(was) < 64 or was.std() == 0 or made.std() == 0:
        return None
    reach = int(DRIFT_SEARCH_MS / 1000 * rate / DRIFT_HOP) + 1
    scores = {lag: float(numpy.dot(was[max(0, -lag):len(was) - max(0, lag)], made[max(0, lag):len(made) - max(0, -lag)])) for lag in range(-reach, reach + 1)}
    return abs(max(scores, key=scores.get)) * DRIFT_HOP / rate * 1000


def singing_starts(samples: numpy.ndarray, rate: int, start: float, end: float) -> float | None:
    """When singing starts in a stretch: the first frame whose voice band rises above the stretch's middle level."""
    power, frequencies = spectrum(samples[int(start * rate):int(end * rate)])
    frequencies = frequencies * rate
    voice = numpy.log10(power[:, (frequencies >= VOICE[0]) & (frequencies < VOICE[1])].sum(axis=1) + 1e-10)
    if len(voice) < 8:
        return None
    rising = numpy.flatnonzero(voice > numpy.median(voice) + 0.5 * voice.std())
    return start + rising[0] * HOP / rate if rising.size else None


BEAT_SIDE = 4.0  # seconds of drums either side of a moment that place the beats around it


def beat_offset(samples: numpy.ndarray, rate: int, seconds: float, bpm: float) -> float:
    """How far a moment is from the nearest beat, as a share of a beat (0 to 0.5), the beats placed by the drums around
    it: a grid counted from the song's start at its nominal tempo drifted off the real one (gate 2, 2026-11-18)."""
    beat = 60 / bpm
    first = max(0.0, seconds - BEAT_SIDE)
    strength = kick_onsets(samples[int(first * rate):int((seconds + BEAT_SIDE) * rate)], rate)
    times = first + numpy.arange(len(strength)) * DRIFT_HOP / rate
    phases = numpy.linspace(0, beat, 96, endpoint=False)
    scores = [float(strength[numpy.abs((times - phase) / beat - numpy.round((times - phase) / beat)) * beat < 0.012].sum()) for phase in phases]
    position = ((seconds - phases[int(numpy.argmax(scores))]) / beat) % 1
    return float(min(position, 1 - position))


def percentile_of(value: float, spread: list[float]) -> float:
    return round(100 * sum(1 for other in spread if other <= value) / max(len(spread), 1), 1)


def take_basics(original: numpy.ndarray, rate: int) -> dict:
    """The part of a take's spread its audio alone decides: its color jumps and loudness steps across every half second,
    how much it changes frame to frame, its biggest change, and the change near each moment. The heaviest part, and the
    same for every line of a take, so the engine works it out once a take (line_fix.py › prepare) and keeps it."""
    length = len(original) / rate
    bands = band_energies(original, rate)
    moments = [float(at) for at in numpy.arange(2.0, length - 2.0, 0.5)]
    jumps = [value for at in moments if (value := jump(bands, at, rate)) is not None]
    steps = [abs(level(original, rate, at + GUARD, at + LOUDNESS_SIDE) - level(original, rate, at - LOUDNESS_SIDE, at - GUARD)) for at in moments]
    changes = flux(original)
    side = max(1, frame_at(CLICK_SIDE, rate))
    clicks = [float(changes[max(0, frame_at(at, rate) - side):frame_at(at, rate) + side + 1].max()) for at in moments]
    return {"jumps": jumps, "clicks": clicks, "changes": changes, "steps": [step for step in steps if numpy.isfinite(step)],
            "biggest_change": float(changes[frame_at(1.0, rate):frame_at(length - 1.0, rate)].max())}


def take_spread(original: numpy.ndarray, rate: int, times: list, heard: list[dict], bpm: float, basics: dict | None = None) -> dict:
    """What the take itself does, against which every try is judged: its color jumps and loudness steps across each
    second, its biggest click (take_basics, worked out here unless given), how much its voice and pitch classes change
    line to line, how its lines start against the beat."""
    sung = [time for time, line in zip(times, heard) if time and line["sung"] > 0]
    voices = [voice_cepstrum(original[int(start * rate):int(end * rate)], rate) for start, end in sung]
    keys = [chroma(original[int(start * rate):int(end * rate)], rate) for start, end in sung]
    voice_moves = [float(numpy.linalg.norm(one - other)) for one, other in zip(voices, voices[1:]) if one is not None and other is not None]
    key_moves = [1 - float(numpy.corrcoef(one, other)[0, 1]) for one, other in zip(keys, keys[1:]) if one is not None and other is not None]
    flows = [beat_offset(original, rate, starts, bpm) for start, end in sung if (starts := singing_starts(original, rate, start, end)) is not None]
    return {**(basics or take_basics(original, rate)), "voice_moves": voice_moves, "key_moves": key_moves, "flows": flows}


def seams_of(audio: numpy.ndarray, original: numpy.ndarray, rate: int, edges: tuple[float, float], spread: dict) -> list[dict]:
    """Each edge's color jump, loudness step beyond the take's own, and click, against the take's own spread."""
    length = len(original) / rate
    bands, changes, original_changes = band_energies(audio, rate), flux(audio), spread["changes"]
    seams = []
    for at in edges:
        if at <= 1.0 or at >= length - 1.0:
            continue
        colour = jump(bands, at, rate)
        step_redo = level(audio, rate, at + GUARD, at + LOUDNESS_SIDE) - level(audio, rate, at - LOUDNESS_SIDE, at - GUARD)
        step_was = level(original, rate, at + GUARD, at + LOUDNESS_SIDE) - level(original, rate, at - LOUDNESS_SIDE, at - GUARD)
        near = slice(frame_at(at - CLICK_SIDE, rate), frame_at(at + CLICK_SIDE, rate) + 1)
        # Only what the seam adds counts: a cut moved beside the take's own drum hit isn't a click (gate 2's re-measure,
        # 2026-11-18: every try of one line "clicked" at the same 0.32, the take's own hit 30 ms away).
        click = max(0.0, float(changes[near].max()) - float(original_changes[near].max()))
        seams.append({"at": round(at, 2), "colour_db": None if colour is None else round(colour, 2),
                      "colour_pct": None if colour is None else percentile_of(colour, spread["jumps"]),
                      "loudness_step_db": round(abs(step_redo), 2), "loudness_beyond_db": round(abs(step_redo) - abs(step_was), 2),
                      # What a listener hears is the step beyond the take's own there (a chorus's entry steps up anyway).
                      "loudness_pct": percentile_of(abs(abs(step_redo) - abs(step_was)), spread["steps"]),
                      "click": round(click / spread["biggest_change"], 2),
                      # What it adds, against the size of the take's own transients (gate 2: "below the take's biggest" was weak).
                      "click_pct": percentile_of(click, spread["clicks"])})
    return seams


def fine_tune(original: numpy.ndarray, source: numpy.ndarray, rate: int, start: float, end: float, original_file: Path, scratch: Path) -> dict:
    """The brief's fine-tune, as the app will do it: the candidate laid into the take by our own splice. Each edge moves to
    the quietest 10 ms near it (quiet in both the take and the candidate), takes the crossfade (10 to 80 ms) that clicks
    least there, and the level is matched at the edges by the engine's redo_level.py. `original` and `source` are the
    take and the candidate, whole and in stereo, the candidate in place."""
    from music_engine.redo_level import match_redo_level
    take_mono, source_mono = original.mean(axis=1), source.mean(axis=1)
    step = int(0.01 * rate)

    def quietest(around: float) -> float:
        first = max(0, int((around - QUIET_SEARCH) * rate))
        last = min(len(take_mono), int((around + QUIET_SEARCH) * rate))
        levels = [max(float(numpy.sqrt(numpy.mean(take_mono[at:at + step] ** 2))), float(numpy.sqrt(numpy.mean(source_mono[at:at + step] ** 2))))
                  for at in range(first, max(first + 1, last - step), step)]
        return (first + int(numpy.argmin(levels)) * step + step / 2) / rate

    def laid(edges: tuple[float, float], fades: tuple[float, float]) -> numpy.ndarray:
        tuned = original.copy()
        (first, last), (fade_in, fade_out) = edges, fades
        inside = slice(int((first + fade_in / 2) * rate), int((last - fade_out / 2) * rate))
        tuned[inside] = source[inside]
        for at, fade, rising in ((first, fade_in, True), (last, fade_out, False)):
            region = slice(int((at - fade / 2) * rate), int((at + fade / 2) * rate))
            ramp = numpy.sin(numpy.linspace(0, numpy.pi / 2, region.stop - region.start)) ** 2
            ramp = ramp if rising else ramp[::-1]
            tuned[region] = original[region] * (1 - ramp[:, None]) + source[region] * ramp[:, None]
        return tuned

    def click_at(audio: numpy.ndarray, at: float) -> float:
        piece = audio[max(0, int((at - 0.5) * rate)):int((at + 0.5) * rate)].mean(axis=1)
        changes = flux(piece)
        middle = frame_at(min(0.5, at), rate)
        side = max(1, frame_at(CLICK_SIDE, rate))
        return float(changes[max(0, middle - side):middle + side + 1].max())

    edges = (quietest(start), quietest(end))
    fades = [0.04, 0.04]
    for side, at in enumerate(edges):  # each edge's own crossfade: the one that clicks least there
        fades[side] = min(FADES, key=lambda fade: click_at(laid(edges, tuple(fade if index == side else fades[index] for index in range(2))), at))
    tuned = laid(edges, tuple(fades))
    scratch.mkdir(parents=True, exist_ok=True)
    written = scratch / "fine-tuned.flac"
    soundfile.write(str(written), tuned, rate, format="FLAC", subtype="PCM_16")
    match_redo_level(original_file, written, *edges)
    matched, _ = soundfile.read(str(written), dtype="float32", always_2d=True)
    written.unlink()
    return {"audio": matched.mean(axis=1), "stereo": matched, "edges": (round(edges[0], 3), round(edges[1], 3)), "fades_ms": [round(fade * 1000) for fade in fades]}


def judge(row: dict, take: dict, original: numpy.ndarray, redo: numpy.ndarray, tuned: dict, rate: int, spread: dict, bpm: float) -> dict:
    """One candidate's numbers and verdict against its take. What belongs to the candidate itself (heard, neighbors, the
    beat, singer, key, flow) is measured on `redo`, the candidate as made; what belongs to where the cut falls (each
    seam's color, loudness step and click) on `tuned`, after the fine-tune moved the cut (gate 2, 2026-11-18)."""
    index, start, end = row["line"], row["start"], row["end"]
    verdict: dict = {"try": row["try"], "seconds": row["seconds"]}
    heard = row["heard"]
    verdict["line_heard"] = heard[index] > 0
    lost = [other + 1 for other in range(max(0, index - NEIGHBOURS), min(len(heard), index + NEIGHBOURS + 1))
            if other != index and take["heard"][other]["sung"] > 0 and heard[other] == 0]
    verdict["neighbours_lost"] = lost
    as_made = seams_of(redo, original, rate, (start, end), spread)
    fine_tuned = seams_of(tuned["audio"], original, rate, tuned["edges"], spread)

    def seam_fit(seams: list[dict]) -> float:
        places = [seam[key] for seam in seams for key in ("colour_pct", "loudness_pct", "click_pct") if seam[key] is not None]
        return statistics.mean(places) if places else 999.0
    # The brief's step 5: the fine-tuned cut is kept only where it fits better than the cut as made.
    kept = seam_fit(fine_tuned) <= seam_fit(as_made)
    seams = fine_tuned if kept else as_made
    verdict["seams"], verdict["seams_as_made"] = seams, as_made
    verdict["fine_tune"] = {"kept": kept, "edges": list(tuned["edges"]), "fades_ms": tuned["fades_ms"]}
    verdict["click"] = max((seam["click"] for seam in seams), default=0.0)
    verdict["drift_ms"] = None if (drift := drift_ms(original, redo, rate, start, end)) is None else round(drift, 1)
    # The nearest sung line each side, up to NEAREST away: run 4's lines between unsung ones had none adjacent.
    def nearest(step: int) -> int | None:
        return next((other for other in range(index + step, index + step * (NEAREST + 1), step)
                     if 0 <= other < len(take["times"]) and take["times"][other] and take["heard"][other]["sung"] > 0), None)
    beside = [(other, take["times"][other]) for other in (nearest(-1), nearest(1)) if other is not None]
    patch_voice, patch_key = voice_cepstrum(redo[int(start * rate):int(end * rate)], rate), chroma(redo[int(start * rate):int(end * rate)], rate)
    voices = [voice_cepstrum(original[int(a * rate):int(b * rate)], rate) for _, (a, b) in beside]
    keys = [chroma(original[int(a * rate):int(b * rate)], rate) for _, (a, b) in beside]
    voice_moves = [float(numpy.linalg.norm(patch_voice - voice)) for voice in voices if voice is not None and patch_voice is not None]
    key_moves = [1 - float(numpy.corrcoef(patch_key, key)[0, 1]) for key in keys if key is not None and patch_key is not None]
    verdict["singer"] = None if not voice_moves else round(statistics.mean(voice_moves), 3)
    verdict["singer_pct"] = None if not voice_moves else percentile_of(statistics.mean(voice_moves), spread["voice_moves"])
    verdict["key"] = None if not key_moves else round(statistics.mean(key_moves), 3)
    verdict["key_pct"] = None if not key_moves else percentile_of(statistics.mean(key_moves), spread["key_moves"])
    starts = singing_starts(redo, rate, start, end)
    flow = None if starts is None else beat_offset(redo, rate, starts, bpm)
    verdict["flow"] = None if flow is None else round(flow, 3)
    verdict["flow_pct"] = None if flow is None else percentile_of(flow, spread["flows"])
    verdict["kick_kept"] = correlation(onsets(original, rate, KICK)[frame_at(start, rate):frame_at(end, rate)],
                                       onsets(redo, rate, KICK)[frame_at(start, rate):frame_at(end, rate)])
    # Rejected outright, in the brief's order; the first reason found is the one said.
    reasons = []
    if not verdict["line_heard"]:
        reasons.append("not heard")
    if lost:
        reasons.append(f"lost line {', '.join(map(str, lost))}")
    if verdict["click"] > 1.0:
        reasons.append("click")
    if verdict["drift_ms"] is not None and verdict["drift_ms"] > LARGEST_DRIFT_MS:
        reasons.append("beat moved")
    verdict["rejected"] = reasons
    # The seam fit, ranked: each measure's place in the take's own spread, averaged; under the 90th each passes.
    places = [seam[key] for seam in seams for key in ("colour_pct", "loudness_pct", "click_pct") if seam[key] is not None]
    places += [verdict[key] for key in ("singer_pct", "key_pct", "flow_pct") if verdict[key] is not None]
    verdict["fit"] = round(statistics.mean(places), 1) if places else None
    verdict["outside_90th"] = sorted({key.removesuffix("_pct") for seam in seams for key in ("colour_pct", "loudness_pct", "click_pct") if (seam[key] or 0) > PERCENTILE}
                                     | {key.removesuffix("_pct") for key in ("singer_pct", "key_pct", "flow_pct") if (verdict[key] or 0) > PERCENTILE})
    return verdict


FADE_SECONDS = 0.04


BEATS_A_BAR = 4


COVERS_SECONDS = 0.3  # a cut reaching this far into a sung line beside it would change that line


BREATH_SECONDS = 0.3  # kept each side of the copy's sung line


ALIGN_SEARCH = 0.15  # the drums lined up within this of the bar's snap


ALIGN_SIDE = 3.0  # seconds either side of the cut whose drums are lined up


def words(text: str) -> str:
    """A line's words for matching its copies: letters and digits in any script, the rest one space. Only [a-z0-9] kept,
    every line in Korean, Arabic or Russian came out empty and matched every other (found 2026-11-18)."""
    return re.sub(r"[\W_]+", " ", text.lower()).strip()


def splice(original: numpy.ndarray, rate: int, start: float, end: float, shift: float) -> numpy.ndarray:
    """The take with [start, end] replaced by the audio `shift` seconds away, an equal-power crossfade at each edge."""
    spliced = original.copy()
    first, last, fade = int(start * rate), int(end * rate), int(FADE_SECONDS * rate)
    source = int(round(shift * rate))
    piece = original[first - source - fade:last - source + fade].copy()
    if len(piece) != last - first + 2 * fade:
        raise ValueError("the copy runs off the take")
    ramp = numpy.sin(numpy.linspace(0, numpy.pi / 2, 2 * fade)) ** 2
    region = spliced[first - fade:last + fade]
    blend = numpy.ones(len(region))
    blend[:2 * fade] = ramp
    blend[-2 * fade:] = ramp[::-1]
    spliced[first - fade:last + fade] = region * (1 - blend[:, None]) + piece * blend[:, None]
    return spliced


def lined_up(original: numpy.ndarray, rate: int, start: float, end: float, shift: float) -> float:
    """The shift that lines the copy's drums up with the gap's best, within ALIGN_SEARCH of the bar's snap.

    Each lag moves the copy's window by exactly one onset frame (DRIFT_HOP samples), so the copy's onsets come from one
    pass over the whole stretch the lags cover, each lag's window a slice of it, its first frame zero as a window's own
    first frame is (kick_onsets prepends it). That's a pass, not one a lag: 9 s a copy became a fraction of one on this
    Mac (2026-11-18). A lag whose window wouldn't start on the pass's frames is worked out alone, as before, so the
    numbers are the same (run 4 and 5's own-copy.json, byte for byte)."""
    first, last = max(0.0, start - ALIGN_SIDE), min(len(original) / rate, end + ALIGN_SIDE)
    gap = kick_onsets(original[int(first * rate):int(last * rate)], rate)
    reach = int(ALIGN_SEARCH * rate / DRIFT_HOP)
    windows = {}
    for lag in range(-reach, reach + 1):
        moved = shift + lag * DRIFT_HOP / rate
        if first - moved < 0 or last - moved > len(original) / rate:
            continue
        windows[lag] = (moved, int((first - moved) * rate), int((last - moved) * rate))
    if not windows:
        return shift
    lowest = min(begin for _, begin, _ in windows.values())
    passed = kick_onsets(original[lowest:max(stop for _, _, stop in windows.values())], rate)
    best, best_score = shift, -1.0
    for lag in sorted(windows):
        moved, begin, stop = windows[lag]
        frames = 1 + max(0, (stop - begin - FRAME) // DRIFT_HOP)
        offset, aligned = divmod(begin - lowest, DRIFT_HOP)
        if aligned == 0 and offset + frames <= len(passed):
            copy = passed[offset:offset + frames].copy()
            copy[0] = 0.0  # a window's own first frame has nothing before it
        else:
            copy = kick_onsets(original[begin:stop], rate)
        size = min(len(gap), len(copy))
        score = float(numpy.dot(gap[:size], copy[:size]))
        if score > best_score:
            best, best_score = moved, score
    return best


def quietest(samples: numpy.ndarray, rate: int, around: float) -> float:
    """The quietest 10 ms within QUIET_SEARCH of a moment: where a cut is least heard."""
    step = int(0.01 * rate)
    first = max(0, int((around - QUIET_SEARCH) * rate))
    piece = samples[first:int((around + QUIET_SEARCH) * rate)]
    levels = [float(numpy.sqrt(numpy.mean(piece[at:at + step] ** 2))) for at in range(0, max(1, len(piece) - step), step)]
    return (first + int(numpy.argmin(levels)) * step + step / 2) / rate


def candidates(original: numpy.ndarray, rate: int, song: dict, take: dict, index: int) -> list[dict]:
    """Every sung copy of the line in its take: placed on the bar, lined up with the drums, cut around its own line at
    the quietest points, leaving the gap's sung neighbors untouched."""
    beat = 60 / song["bpm"]
    bar = beat * BEATS_A_BAR
    times, heard = take["times"], take["heard"]
    gap = times[index]
    found = []
    for other, line in enumerate(heard):
        if other == index or line["sung"] == 0 or not times[other] or words(line["text"]) != words(heard[index]["text"]):
            continue
        distance = gap[0] - times[other][0]
        shift = round(distance / bar) * bar
        if abs(distance - shift) > beat:
            shift = round(distance / beat) * beat  # no whole bar fits: whole beats, so the beat still lines up
        shift = lined_up(original, rate, gap[0], gap[1], shift)
        start = quietest(original, rate, times[other][0] - BREATH_SECONDS + shift)
        end = quietest(original, rate, times[other][1] + BREATH_SECONDS + shift)
        found.append({"copy_line": other + 1, "shift": round(shift, 3), "distance": round(distance, 3), "start": round(start, 2), "end": round(end, 2)})
    return found
