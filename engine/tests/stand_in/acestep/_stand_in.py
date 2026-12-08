import json
import os

calls: list[tuple[str, dict]] = []
# The lyrics of each song with singing the stand-in made, oldest first: what the stand-in recognizers
# (mlx_whisper, whisper) hear, one song per hearing.
LYRICS_MADE: list[str] = []


def record(name: str, **details) -> None:
    calls.append((name, details))
    path = os.environ.get("STAND_IN_CALLS")
    if path:
        with open(path, "a", encoding="utf-8") as file:
            file.write(json.dumps({"call": name, **details}, default=str) + "\n")


def flag(name: str) -> bool:
    return os.environ.get(name) == "1"
