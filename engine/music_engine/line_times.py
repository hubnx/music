"""Each heard line's time: the engine's line timing paired with a take's hearing, as the app pairs them. Its own module,
with only Python's own library, so the card runs' orchestrators (check_on_modal.py, which has no numpy) import it too;
the engine's Fix this line (line_fix.py) pairs with it."""
from __future__ import annotations


def line_times(lines: list[dict], heard: list[dict]) -> list[tuple[float, float] | None]:
    """Each heard line's time from the engine's timing: paired in order, by words when the lists
    differ in length, as the app pairs them (app/src/lyric-lines.ts › timeLyrics)."""
    if len(lines) == len(heard):
        paired = lines
    else:
        paired, position = [], 0
        for line in heard:
            found = next((index for index in range(position, len(lines)) if lines[index]["text"].strip() == line["text"].strip()), None)
            paired.append(lines[found] if found is not None else {"start": None})
            position = found + 1 if found is not None else position
    return [(line["start"], line["end"]) if line.get("start") is not None else None for line in paired]
