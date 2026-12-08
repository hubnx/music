"""How often the text model writes lyrics the engine would refuse, for the ideas the app's chips fill in
(app/src/words.ts › examples and occasions, and the eight short ones before 0.1.24): each idea written a
few times as the engine asks (its language locked, its temperature), every writing classified by the
engine's own checks (song_text.lyrics_problem: repetitive, wrong language or script, empty; the lyrics
filter's blocked words), and the style (caption) checked for another language named in it or characters
of another script. Tells how many writings a good one takes, and whether fuller ideas write worse. Run by
check_on_modal.py --writing with the engine's Python, from the engine's folder:
    python check_writing.py <models folder> '<{"sets": {"name": [ideas]} or "chips", "writings": 4, "processor": false}>'
"chips": the ideas the app's chips fill in now (chip_ideas). "processor": no graphics card, the text model alone on the
processor, as GitHub's free runner measures it (.github/workflows/writing-lengths.yml): a writing's length and outcome
are the model's and its sampling's, not the hardware's, so they carry to any card; its seconds don't. Each writing's raw
output length is kept, and the limit it ran against, so a runaway writing shows (2026-11-18: one ran
3 minutes 15 seconds to the limit and came back empty, making the first song 259 s at 8 GB).
Prints one line, "RESULTS " and the JSON."""
from __future__ import annotations

import json
import os
from contextlib import nullcontext
import re
import sys
import time
from pathlib import Path

# Another language named in an English style, as the text model sometimes writes ("Dutch pop song").
OTHER_LANGUAGE_NAMED = re.compile(r"\b(dutch|french|german|spanish|italian|portuguese|japanese|korean|chinese|mandarin|"
                                  r"cantonese|russian|hindi|arabic|turkish|swedish|polish)\b", re.IGNORECASE)
NOT_LATIN = re.compile(r"[^\x00-\x7FÀ-ɏ‐-›]")


# The chips before 0.1.24: one short idea each (app/src/words.ts at v0.1.23).
SHORT_CHIP_IDEAS = [
    "an upbeat pop song about a summer road trip", "a heartfelt acoustic ballad about coming home",
    "a confident hip-hop track about chasing your dreams", "an anthemic rock song about never giving up",
    "a country song about a small town and old friends", "a smooth R&B love song",
    "a laid-back lo-fi song about a rainy afternoon", "a gentle lullaby for a sleepy baby",
]


def chip_ideas() -> dict:
    """The ideas the app's chips fill in now, read from app/src/words.ts: the styles' and the occasions'."""
    import re

    words = (Path(__file__).resolve().parent.parent / "app" / "src" / "words.ts").read_text()
    styles, occasions = words.split("    examples: [", 1)[1].split("    occasions: [", 1)
    ideas = lambda block: [idea for array in re.findall(r"ideas: \[(.*?)\]", block, re.S) for idea in re.findall(r'"([^"]+)"', array)]  # noqa: E731
    return {"short chips (0.1.23)": SHORT_CHIP_IDEAS, "style chips (0.1.24)": ideas(styles),
            "occasions (0.1.24)": ideas(occasions.split("    nameLabel", 1)[0])}



def writing_summary(results: list[dict], writings: int) -> str:
    """By set of ideas: the first writings' problems, how many ideas had a good writing within one to four
    tries, and the styles that named another language or held another script."""
    lines = []
    for set_name in dict.fromkeys(result["set"] for result in results):
        mine = [result for result in results if result["set"] == set_name]
        ideas = list(dict.fromkeys(result["idea"] for result in mine))
        first = [result for result in mine if result["writing"] == 0]
        problems = {}
        for result in mine:
            if result["problem"]:
                problems[result["problem"]] = problems.get(result["problem"], 0) + 1
        within = []
        for tries in range(1, writings + 1):
            good = sum(any(result["problem"] is None for result in mine if result["idea"] == idea and result["writing"] < tries) for idea in ideas)
            within.append(f"{good}/{len(ideas)}")
        lines.append(f"{set_name}: {len(ideas)} ideas, {len(mine)} writings; first writing refused {sum(1 for result in first if result['problem'])}"
                     f"/{len(first)}; refused by kind {problems}; a good one within 1–{writings} tries: {', '.join(within)}; styles naming another"
                     f" language {sum(result['caption_names_language'] for result in mine)}, another script {sum(result['caption_other_script'] for result in mine)};"
                     f" lines {sum(result['lines'] for result in mine) / len(mine):.0f} a writing")
    lines += writing_times(results)
    return "\n".join(lines)


def writing_times(results: list[dict]) -> list[str]:
    """How long writings take, by outcome; the token lengths of the writings the engine would use (what a cap on a
    runaway writing is set from, 2026-11-18); and each idea's wait until a writing is accepted, tried as
    the engine tries (up to WRITING_ATTEMPTS, a refused one written again)."""
    import statistics

    def spread(values: list[float]) -> str:
        ordered = sorted(values)
        return (f"median {statistics.median(ordered):.0f}, 95th {ordered[int(0.95 * (len(ordered) - 1))]:.0f}, largest {ordered[-1]:.0f}"
                if ordered else "none")
    computer = next((result.get("computer") for result in results if result.get("computer")), None)
    out = [f"\nthe writings' pace{f' (acting as {computer})' if computer else ''}:"]
    for outcome, test in (("used", lambda result: result["problem"] is None), ("refused as repetitive", lambda result: result["problem"] == "repetitive"),
                          ("empty", lambda result: result["problem"] == "empty"), ("any other refusal", lambda result: result["problem"] not in (None, "repetitive", "empty"))):
        mine = [result for result in results if test(result)]
        if mine:
            out.append(f"  {outcome} ({len(mine)}): seconds {spread([result['seconds'] for result in mine])}; tokens "
                       f"{spread([result['tokens'] for result in mine if result.get('tokens') is not None])}")
    waits = []
    for idea in dict.fromkeys(result["idea"] for result in results):
        mine = sorted((result for result in results if result["idea"] == idea), key=lambda result: result["writing"])
        for first in range(0, len(mine), 4):  # each run of up to four tries, as one song's writing
            spent = 0.0
            for result in mine[first:first + 4]:
                spent += result["seconds"]
                if result["problem"] is None:
                    break
            waits.append(spent)
    out.append(f"  a song's writing, tried as the engine tries ({len(waits)} songs): seconds {spread(waits)}")
    raw = [result for result in results if result.get("raw_tokens") is not None]
    limit = next((result["limit"] for result in results if result.get("limit")), None)
    if raw:
        at_limit = [result for result in raw if limit and result["raw_tokens"] >= limit - 16]
        out.append(f"  raw output tokens, every writing ({len(raw)}): {spread([result['raw_tokens'] for result in raw])}; the limit {limit}; "
                   f"ran to the limit {len(at_limit)} ({len(at_limit) / len(raw):.0%}), of which used {sum(1 for result in at_limit if result['problem'] is None)}")
        used = [result for result in raw if result["problem"] is None]
        per_second = [result["raw_tokens"] / result["song_seconds"] for result in used if result.get("song_seconds")]
        out.append(f"  used writings' raw tokens ({len(used)}): {spread([result['raw_tokens'] for result in used])}; per second of the song it "
                   f"suggests {spread([value * 100 for value in per_second])} (hundredths)" if used else "  no used writing")
    return out



def main() -> None:
    models, plan = Path(sys.argv[1]).resolve(), json.loads(sys.argv[2])
    if plan["sets"] == "occasions":
        plan["sets"] = {name: ideas for name, ideas in chip_ideas().items() if name.startswith("occasions")}
    if plan["sets"] == "chips":
        plan["sets"] = {name: ideas for name, ideas in chip_ideas().items() if "0.1.23" not in name}  # the chips the app shows now
    if "shard" in plan:  # one of several jobs: every count-th idea from its index
        index, count = plan["shard"]
        plan["sets"] = {name: [idea for number, idea in enumerate(ideas) if number % count == index] for name, ideas in plan["sets"].items()}
    os.environ["ACESTEP_CHECKPOINTS_DIR"] = str(models)
    from acestep.gpu_config import get_gpu_config, resolve_lm_backend, set_global_gpu_config
    from acestep.inference import create_sample
    from acestep.llm_inference import LLMHandler
    from music_engine.acestep_engine import TEXT_TEMPERATURE
    from music_engine.computer import settings_for
    from music_engine.acestep_engine import read_computer
    from music_engine.lyrics_filter import holds_blocked_terms
    from music_engine.models import download_missing_models
    from music_engine.song_text import lyrics_problem, singing_language
    from music_engine.writing_guard import guarded_writing

    gpu = get_gpu_config()
    set_global_gpu_config(gpu)
    if plan.get("processor"):
        from huggingface_hub import snapshot_download

        from music_engine.computer import TEXT_MODEL
        from music_engine.models import ACE_STEP_ORGANISATION, PINNED

        repo = f"{ACE_STEP_ORGANISATION}{TEXT_MODEL}"  # only the text model, at the revision the engine uses, where ACE-Step looks for it
        snapshot_download(repo_id=repo, revision=PINNED[repo], local_dir=str(models / TEXT_MODEL))
        text_model, backend, device, offload, described = TEXT_MODEL, "pt", "cpu", False, {"processor": True}
    else:
        computer, tier = read_computer()
        settings = settings_for(computer, tier)
        download_missing_models(models, settings.text_model, lambda *event, **fields: None, computer.kind)
        # Loaded as the engine loads it (acestep_engine.py › load_engine), so a card standing in for a smaller one
        # (MAX_CUDA_VRAM) writes at that card's pace: the text model off the card, or offloaded, where it would be.
        text_model, backend, offload = settings.text_model, settings.text_model_backend, settings.offload
        device = "auto" if settings.text_model_on_card else "cpu"
        described = {"memory_gb": computer.memory_gb, "backend": backend, "on_card": settings.text_model_on_card}
    text = LLMHandler()
    status, ok = text.initialize(checkpoint_dir=str(models), lm_model_path=text_model, backend=backend, device=device, offload_to_cpu=offload)
    if not ok:
        raise SystemExit(status)
    tokenizer = getattr(text, "llm_tokenizer", None)
    # Each writing's raw output, before the lyrics are cut from it: how long it ran, which a runaway shows.
    generate, last = text.generate_from_formatted_prompt, {}

    def kept_output(*args, **kwargs):
        output, status = generate(*args, **kwargs)
        last["tokens"] = len(tokenizer.encode(output or "")) if tokenizer is not None else None
        last["text"] = output or ""
        return output, status
    text.generate_from_formatted_prompt = kept_output
    try:  # the limit a writing with no song length runs against (llm_inference.py › _compute_max_new_tokens)
        limit = text._compute_max_new_tokens(None, "understand", fallback_max=getattr(getattr(text, "llm", None) and text.llm.config, "max_new_tokens", 4096))
    except Exception:
        limit = None
    results = []
    if plan.get("compare_guard"):
        print("RESULTS " + json.dumps(compared_with_guard(plan, text, tokenizer, last, create_sample), ensure_ascii=False))
        return
    for set_name, ideas in plan["sets"].items():
        for idea in ideas:
            language = singing_language(idea, None, "en")
            for writing in range(plan["writings"]):
                started = time.perf_counter()
                last.clear()
                # repetition_penalty: a variant weighed against lines looping (2026-11-18); the engine's is ACE-Step's 1.0.
                # guarded: the engine's own cap and loop stop around the writing, as the engine writes (writing_guard.py).
                with (guarded_writing(text) if plan.get("guarded") else nullcontext({"looped": False})) as guard:
                    sample = create_sample(text, query=idea, instrumental=False, vocal_language=language, temperature=TEXT_TEMPERATURE,
                                           repetition_penalty=plan.get("repetition_penalty", 1.0))
                lyrics = sample.lyrics if sample.success else ""
                problem = lyrics_problem(lyrics, language) if sample.success else "failed"
                written = (sample.caption or "") + "\n" + lyrics
                results.append({
                    "set": set_name, "idea": idea, "writing": writing, "language": language, "seconds": round(time.perf_counter() - started, 1),
                    "tokens": len(tokenizer.encode(written)) if tokenizer is not None else None,
                    "raw_tokens": last.get("tokens"), "limit": limit, "song_seconds": getattr(sample, "duration", None),
                    "repetition_penalty": plan.get("repetition_penalty", 1.0), "guarded": bool(plan.get("guarded")), "looped": guard["looped"],
                    "computer": described,
                    "problem": problem or ("blocked_words" if holds_blocked_terms(lyrics, language) else None),
                    "lines": sum(1 for line in lyrics.splitlines() if line.strip() and not line.strip().startswith("[")),
                    "caption_names_language": bool(OTHER_LANGUAGE_NAMED.search(sample.caption or "")) if language == "en" else False,
                    "caption_other_script": bool(NOT_LATIN.search(sample.caption or "")) if language == "en" else False,
                    "caption": sample.caption, "lyrics": lyrics})
    print("RESULTS " + json.dumps(results, ensure_ascii=False))


def compared_with_guard(plan: dict, text, tokenizer, last: dict, create_sample) -> list[dict]:
    """Each idea written twice from one seed, unguarded then guarded (writing_guard.py): whether the guarded writing is
    the unguarded one token for token up to where the guard ended it (2026-11-18: if the cap's narrowed
    length rule steered the writing, the occasions' refusals could rise). The processor's sampling repeats exactly for a
    seed. Each judged by today's rules too, for the unguarded refusal rate on new seeds."""
    import torch

    from music_engine.acestep_engine import TEXT_TEMPERATURE
    from music_engine.song_text import lyrics_problem, singing_language
    from music_engine.writing_guard import guarded_writing

    rows = []
    for set_name, ideas in plan["sets"].items():
        for number, idea in enumerate(ideas):
            language = singing_language(idea, None, "en")
            for writing in range(plan["writings"]):
                seed = 1_000 * (number + 1) + writing + plan.get("seed_offset", 0)
                written = {}
                for way in ("unguarded", "guarded"):
                    torch.manual_seed(seed)
                    last.clear()
                    with (guarded_writing(text) if way == "guarded" else nullcontext({"looped": False})) as guard:
                        sample = create_sample(text, query=idea, instrumental=False, vocal_language=language, temperature=TEXT_TEMPERATURE)
                    lyrics = sample.lyrics if sample.success else ""
                    written[way] = {"ids": tokenizer.encode(last.get("text", "")), "looped": guard["looped"],
                                    "problem": (lyrics_problem(lyrics, language) or None) if sample.success else "failed", "lyrics": lyrics}
                free, kept = written["unguarded"]["ids"], written["guarded"]["ids"]
                # The guarded one is the unguarded one's beginning (its last token left out: a word cut mid-way re-encodes differently).
                matches = len(kept) <= len(free) and kept[:-1] == free[:max(0, len(kept) - 1)]
                rows.append({"set": set_name, "idea": idea, "writing": writing, "seed": seed, "matches": matches,
                             "unguarded_tokens": len(free), "guarded_tokens": len(kept), "looped": written["guarded"]["looped"],
                             "unguarded_problem": written["unguarded"]["problem"], "guarded_problem": written["guarded"]["problem"],
                             "first_difference": next((index for index, (one, other) in enumerate(zip(free, kept)) if one != other), None),
                             "unguarded_lyrics": written["unguarded"]["lyrics"]})
    return rows


if __name__ == "__main__":
    main()
