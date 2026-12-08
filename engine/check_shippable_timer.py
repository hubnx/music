"""The lit lyrics' timer built only from parts that can ship, its window picked on JamendoLyrics' 22 songs
(approved 2026-11-19).

The guarded MMS timer met the bar on the benchmark, but MMS's weights are CC BY-NC 4.0, so it can't ship; it stays the
truth tool. Here the same idea is rebuilt from wav2vec2 CTC aligners whose own model cards say Apache-2.0, on the whole
mix (no separation: Demucs's author calls its weights' license unclear), with the hearing as the guard. It runs on this
Mac's processor from what the lit-lyrics run kept: the songs (local/jamendo/), people's labels and the app's hearing
times (local/engine-check/l4-lit-lyrics/). English decides; French, Spanish and German are small samples.

Two ways, each with a window W (seconds), all on the same 22 songs; the held-out run on December's card then confirms
the one picked with its window frozen, so picking among several here can't flatter it:
- whole: every line's words aligned over the whole song at once (as the MMS timer was), a line's time taken where it
  lies within W of the shifted hearing's, else the shifted hearing's;
- local: each line's words aligned between its neighbors' (the lines before and after it that the hearing timed), over
  their shifted hearing times widened by W, its time taken where it lies within W of its shifted hearing's. Aligned
  alone, a line's start fell to the window's front (the smoke test, one song: 0.8 to 3 s early as W grew), so the
  neighbors hold it in place.
Only lines the hearing timed count, as only those are lit (check_lit_lyrics.held_out_summary does the same).

Aligners (Hugging Face, their cards checked 2026-11-19): English, wav2vec2 base 960h and large 960h LV-60 self
(LibriSpeech); XLSR-53 fine-tunes by Jonatas Grosman for English, French, Spanish and German (Common Voice).

    python check_shippable_timer.py measure <folder>   # each aligner's line starts, into <folder>/starts-<model>.json
    python check_shippable_timer.py summary <folder>   # against people's labels, by the rule; <folder>/summary.txt
    python check_shippable_timer.py held-out <folder> <kept> <songs>   # the frozen aligners only, on held-out songs

Result on the 22 (2026-11-19): the best missed the old bar by 0.01 s, so that question
closed. A new one was set the same day, before any held-out data:
is it clearly better than the shift? FROZEN and ships() below are that decision, written before December's run; <kept>
holds that run's result.json and times.json in the shape of the 22 songs' (KEPT), <songs> the held-out files.
The measure needs torch, torchaudio, transformers, soundfile and numpy; the summary only Python's own library."""
from __future__ import annotations

import json
import sys
import unicodedata
from pathlib import Path

from check_lit_lyrics import NEAR_SECONDS, judged, lit_later_seconds

ENGINE = Path(__file__).resolve().parent
KEPT = ENGINE.parent / "local" / "engine-check" / "l4-lit-lyrics"
SONGS = ENGINE.parent / "local" / "jamendo"

MODELS = {
    "base-960h": ("facebook/wav2vec2-base-960h", ("en",)),
    "large-960h": ("facebook/wav2vec2-large-960h-lv60-self", ("en",)),
    "xlsr-en": ("jonatasgrosman/wav2vec2-large-xlsr-53-english", ("en",)),
    "xlsr-fr": ("jonatasgrosman/wav2vec2-large-xlsr-53-french", ("fr",)),
    "xlsr-es": ("jonatasgrosman/wav2vec2-large-xlsr-53-spanish", ("es",)),
    "xlsr-de": ("jonatasgrosman/wav2vec2-large-xlsr-53-german", ("de",)),
}
WHOLE_WINDOWS = (0.5, 0.75, 1.0, 1.5, 2.0, 3.0)
LOCAL_WINDOWS = (0.5, 1.0, 1.5, 2.0, 3.0)
LANGUAGE_NAMES = {"en": "English", "fr": "French", "es": "Spanish", "de": "German"}
RATE = 16_000
THREADS = 8  # a share of this Mac's cores, so the rest of its work stays quick


def sung_lines(lyrics: str) -> list[str]:
    """The lyrics' sung lines, as the hearing and the labels count them (lit_truth_measure.paragraphs, flattened)."""
    return [line.strip() for line in lyrics.splitlines() if line.strip() and not line.strip().startswith("[")]


def bench(kept: Path = KEPT) -> tuple[list[dict], dict[str, list]]:
    result = json.loads((kept / "result.json").read_text())
    heard = json.loads((kept / "times.json").read_text())["bench"]
    return result["bench"], heard


def song_file(song: dict, songs: Path = SONGS) -> Path:
    return songs / f"subsets__{song['language']}__mp3__{song['name']}.mp3"


def tokens_of(word: str, vocabulary: dict[str, int]) -> list[int]:
    """A word in the aligner's own letters: each character as it is, in the other case, or without its accent;
    anything else dropped."""
    found = []
    for character in word.replace("’", "'").replace("‘", "'"):
        bare = "".join(part for part in unicodedata.normalize("NFKD", character) if not unicodedata.combining(part))
        for candidate in (character, character.lower(), character.upper(), bare.lower(), bare.upper()):
            if candidate in vocabulary:
                found.append(vocabulary[candidate])
                break
    return found


def line_tokens(line: str, vocabulary: dict[str, int], delimiter: int) -> list[int]:
    words = [tokens for tokens in (tokens_of(word, vocabulary) for word in line.split()) if tokens]
    return [token for index, word in enumerate(words) for token in ([delimiter] if index else []) + word]


def first_frame(log_probs, targets: list[int], blank: int, *, at: int = 0) -> int | None:
    """The frame where target token `at` starts, by CTC forced alignment over these frames."""
    import torch
    import torchaudio.functional as functional

    if not targets or log_probs.shape[0] < len(targets) * 2:
        return None
    alignment, scores = functional.forced_align(log_probs[None], torch.tensor([targets], dtype=torch.int32), blank=blank)
    spans = functional.merge_tokens(alignment[0], scores[0].exp())
    return spans[at].start if len(spans) > at else None


def measure(folder: Path, *, kept: Path = KEPT, songs_folder: Path = SONGS, only: set[str] | None = None) -> None:
    import numpy
    import soundfile
    import torch
    import torchaudio.functional as functional
    from transformers import Wav2Vec2ForCTC, Wav2Vec2Processor

    from lit_truth_measure import emission

    torch.set_num_threads(THREADS)
    songs, heard = bench(kept)
    shift = lit_later_seconds()
    folder.mkdir(parents=True, exist_ok=True)
    for name, (repo, languages) in MODELS.items():
        if only is not None and name not in only:
            continue
        target = folder / f"starts-{name}.json"
        if target.exists():
            print(f"{name}: kept from before", flush=True)
            continue
        processor = Wav2Vec2Processor.from_pretrained(repo)
        model = Wav2Vec2ForCTC.from_pretrained(repo).eval()
        vocabulary = processor.tokenizer.get_vocab()
        blank, delimiter = processor.tokenizer.pad_token_id, vocabulary["|"]

        def logits(chunk):
            # The feature extractor normalises each input to zero mean and unit variance; done per chunk here.
            chunk = (chunk - chunk.mean()) / torch.sqrt(chunk.var() + 1e-7)
            return model(chunk).logits, None

        found = {}
        for song in (song for song in songs if song["language"] in languages):
            audio, rate = soundfile.read(song_file(song, songs_folder), dtype="float32", always_2d=True)
            mono = functional.resample(torch.from_numpy(numpy.ascontiguousarray(audio.mean(axis=1))), rate, RATE).numpy()
            scores, seconds_a_frame = emission(logits, mono, "cpu")
            log_probs = torch.log_softmax(scores.float(), dim=-1)
            lines = [line_tokens(line, vocabulary, delimiter) for line in sung_lines(song["lyrics"])]
            # whole: every line at once, each line's start its first token's
            transcript, first = [], []
            for tokens in lines:
                if tokens:
                    transcript += [delimiter] if transcript else []
                    first.append(len(transcript))
                    transcript += tokens
                else:
                    first.append(None)
            whole = [None] * len(lines)
            try:
                if transcript:
                    alignment, frame_scores = functional.forced_align(log_probs[None], torch.tensor([transcript], dtype=torch.int32), blank=blank)
                    spans = functional.merge_tokens(alignment[0], frame_scores[0].exp())
                    whole = [None if index is None else round(spans[index].start * seconds_a_frame, 3) for index in first]
            except RuntimeError as error:  # said, and the song's local way still measured
                print(f"{name}: {song['take']} whole-song alignment failed: {error}", flush=True)
            # local: each line between its timed neighbors, over their shifted hearing times widened by W
            times = heard.get(song["take"], [])
            local = {}
            for window in LOCAL_WINDOWS:
                starts = []
                for index, (tokens, time) in enumerate(zip(lines, times)):
                    if not time or not tokens:
                        starts.append(None)
                        continue
                    before = index - 1 if index > 0 and times[index - 1] and lines[index - 1] else None
                    after = index + 1 if index + 1 < len(lines) and times[index + 1] and lines[index + 1] else None
                    context = (lines[before] + [delimiter] if before is not None else []) + tokens
                    context += [delimiter] + lines[after] if after is not None else []
                    begin = max(0.0, times[before if before is not None else index][0] + shift - window)
                    end = times[after if after is not None else index][1] + shift + window
                    first_index = int(begin / seconds_a_frame)
                    last_index = min(log_probs.shape[0], int(end / seconds_a_frame))
                    frame = first_frame(log_probs[first_index:last_index], context, blank, at=len(lines[before]) + 1 if before is not None else 0)
                    starts.append(None if frame is None else round((first_index + frame) * seconds_a_frame, 3))
                local[str(window)] = starts
            found[song["take"]] = {"whole": whole, "local": local}
            print(f"{name}: {song['take']} {song['name']} done", flush=True)
        target.write_text(json.dumps(found))
        del model


def summary(folder: Path) -> str:
    songs, heard = bench()
    shift = lit_later_seconds()
    starts = {path.stem.removeprefix("starts-"): json.loads(path.read_text()) for path in sorted(folder.glob("starts-*.json"))}
    out = [f"The lit lyrics' timer from shippable parts, on JamendoLyrics' 22 songs (no non-commercial term), against people's "
           f"labels. Lines the hearing timed only, shifted {shift} s as the app does. Bar: median within {NEAR_SECONDS} s and "
           f"90th within 0.5 s; English decides."]
    best = None
    for code, language in LANGUAGE_NAMES.items():
        chosen = [song for song in songs if song["language"] == code]
        small = "" if code == "en" else " (a small sample)"
        out.append(f"\n{language}, {len(chosen)} songs{small}:")
        shifted = [(time[0] + shift, label) for song in chosen
                   for label, time in zip(song["labels"], heard.get(song["take"], [])) if time]
        out.append(judged("  the shift alone", shifted)[0])
        for name, (_, languages) in MODELS.items():
            if code not in languages or name not in starts:
                continue
            ways = [("whole", window) for window in WHOLE_WINDOWS] + [("local", window) for window in LOCAL_WINDOWS]
            for way, window in ways:
                pairs = []
                for song in chosen:
                    kept = starts[name].get(song["take"])
                    if not kept:
                        continue
                    aligned = kept["whole"] if way == "whole" else kept["local"][str(window)]
                    for label, time, start in zip(song["labels"], heard.get(song["take"], []), aligned):
                        if not time:
                            continue
                        later = time[0] + shift
                        pairs.append((start if start is not None and abs(start - later) <= window else later, label))
                line, found = judged(f"  {name}, {way}, W {window} s", pairs)
                out.append(line)
                if code == "en" and found.get("holds"):
                    near = sum(1 for timing, truth in pairs if abs(timing - truth) <= NEAR_SECONDS)
                    if best is None or near > best[0]:
                        best = (near, name, way, window, found)
    if best:
        near, name, way, window, found = best
        out.append(f"\nby the rule (English decides): {name}, {way}, W {window} s holds with the most lines within "
                   f"{NEAR_SECONDS} s ({near} of {found['lines']}); it's frozen for the held-out run on December's card")
    else:
        out.append("\nby the rule (English decides): no way holds; the +0.45 s shift stands alone and December's held-out run is canceled")
    text = "\n".join(out)
    (folder / "summary.txt").write_text(text + "\n")
    return text


# The decision set before December's held-out run (2026-11-19): per language, the aligner and window.
# German has none: it missed on the 22 songs.
FROZEN = {"en": ("large-960h", 2.0), "fr": ("xlsr-fr", 2.0), "es": ("xlsr-es", 2.0)}
SHARE_AT_LEAST, SHARE_GAIN_AT_LEAST, NINETIETH_UNDER, SONG_WORSE_AT_MOST = 0.70, 0.25, 0.7, 0.1


def ships(pairs: list[tuple[str, float, float, float]]) -> tuple[bool, list[str]]:
    """Whether a language's aligner ships, by the bar set before the data: `pairs` are (song, aligned time, shifted
    hearing's time, label) for each line the hearing timed. Every condition said, met or not."""
    import statistics

    from check_lit_lyrics import percentile

    aligned_off = [abs(aligned - label) for _, aligned, _, label in pairs]
    shift_off = [abs(later - label) for _, _, later, label in pairs]
    share, shift_share = (sum(off <= NEAR_SECONDS for off in offs) / len(offs) for offs in (aligned_off, shift_off))
    ninetieth, shift_ninetieth = percentile(aligned_off, 0.9), percentile(shift_off, 0.9)
    worse = []
    for song in sorted({song for song, *_ in pairs}):
        mine = [index for index, pair in enumerate(pairs) if pair[0] == song]
        gap = statistics.median(aligned_off[i] for i in mine) - statistics.median(shift_off[i] for i in mine)
        if gap > SONG_WORSE_AT_MOST:
            worse.append(f"{song} +{gap:.2f} s")
    checks = [
        (share >= SHARE_AT_LEAST and share - shift_share >= SHARE_GAIN_AT_LEAST,
         f"within {NEAR_SECONDS} s: {share:.0%} against the shift's {shift_share:.0%} (needs {SHARE_AT_LEAST:.0%} and {SHARE_GAIN_AT_LEAST * 100:.0f} points more)"),
        (ninetieth < NINETIETH_UNDER and ninetieth < shift_ninetieth,
         f"90th percentile: {ninetieth:.2f} s against the shift's {shift_ninetieth:.2f} s (needs under {NINETIETH_UNDER} s and below the shift's)"),
        (not worse, f"songs more than {SONG_WORSE_AT_MOST} s worse at their median than the shift: {', '.join(worse) or 'none'}"),
    ]
    return all(met for met, _ in checks), [f"{'met' if met else 'MISSED'}: {said}" for met, said in checks]


def held_out(folder: Path, kept: Path, songs_folder: Path) -> str:
    """The frozen aligners on held-out songs, judged by ships(), language by language; <folder>/held-out.txt."""
    measure(folder, kept=kept, songs_folder=songs_folder, only={name for name, _ in FROZEN.values()})
    songs, heard = bench(kept)
    shift = lit_later_seconds()
    out = [f"The frozen shippable timer on {len(songs)} held-out songs, against people's labels; the shift at {shift} s."]
    for code, (name, window) in FROZEN.items():
        starts = json.loads((folder / f"starts-{name}.json").read_text())
        pairs = []
        for song in (song for song in songs if song["language"] == code and song["take"] in starts):
            for label, time, start in zip(song["labels"], heard.get(song["take"], []), starts[song["take"]]["whole"]):
                if time:
                    later = time[0] + shift
                    pairs.append((song["take"], start if start is not None and abs(start - later) <= window else later, later, label))
        if not pairs:
            out.append(f"\n{LANGUAGE_NAMES[code]}: no held-out lines")
            continue
        passed, said = ships(pairs)
        out.append(f"\n{LANGUAGE_NAMES[code]} ({name}, W {window} s, {len(pairs)} lines): {'SHIPS' if passed else 'closes for good'}")
        out += [f"  {line}" for line in said]
    text = "\n".join(out)
    (folder / "held-out.txt").write_text(text + "\n")
    return text


if __name__ == "__main__":
    action, place = sys.argv[1], Path(sys.argv[2])
    if action == "measure":
        measure(place)
    elif action == "held-out":
        print(held_out(place, Path(sys.argv[3]), Path(sys.argv[4])))
    else:
        print(summary(place))
