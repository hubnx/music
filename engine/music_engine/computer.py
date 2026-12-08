"""The settings that fit a computer, from the week-2 speed tests.

Pure rules on plain facts, so they're tested without a graphics card; reading the facts is
acestep_engine.read_computer's job."""
from dataclasses import dataclass
from typing import Literal

# From 12 GB, the models fit on the card beside the text model, which never leaves it, and a song
# takes 17–19 s instead of 30–40 s; below, ACE-Step's moving them on and off has to stay.
KEEP_MODELS_ON_CARD_FROM_GB = 12
# The smallest memories songs were timed on; below them the engine runs but warns.
TESTED_NVIDIA_FROM_GB = 8
TESTED_MAC_FROM_GB = 16  # the M3 Pro peaked at 13.4 GB, partly in float32
# The text model that writes lyrics, style, tempo and key, as timed in the speed tests.
TEXT_MODEL = "acestep-5Hz-lm-0.6B"


@dataclass(frozen=True)
class Computer:
    kind: Literal["nvidia", "apple"]
    name: str  # "NVIDIA GeForce RTX 4060", "Apple M3 Pro"
    memory_gb: float  # the graphics card's memory, or a Mac's unified memory


@dataclass(frozen=True)
class TierDefaults:
    """What ACE-Step's own app picks for this memory size (acestep/gpu_config.py)."""

    tier: str
    offload: bool
    offload_sound_model: bool
    int8: bool
    compile: bool
    text_model_backend: str
    text_model_on_card: bool


@dataclass(frozen=True)
class Settings:
    tier: str
    offload: bool
    offload_sound_model: bool
    int8: bool
    compile: bool
    text_model: str
    text_model_backend: str
    text_model_on_card: bool
    mac_float16: bool  # the sound model and its decoder in float16
    warnings: tuple[str, ...]  # codes; the app words them


def settings_for(computer: Computer, tier: TierDefaults) -> Settings:
    keep_on_card = computer.kind == "nvidia" and computer.memory_gb >= KEEP_MODELS_ON_CARD_FROM_GB
    warnings = []
    if computer.kind == "nvidia" and computer.memory_gb < TESTED_NVIDIA_FROM_GB:
        warnings.append("untested_small_card")
    if computer.kind == "apple" and computer.memory_gb < TESTED_MAC_FROM_GB:
        warnings.append("untested_small_mac")
    return Settings(
        tier=tier.tier,
        offload=tier.offload and not keep_on_card,
        offload_sound_model=tier.offload_sound_model and not keep_on_card,
        int8=tier.int8,
        compile=tier.compile,
        text_model=TEXT_MODEL,
        text_model_backend=tier.text_model_backend,
        text_model_on_card=tier.text_model_on_card,
        mac_float16=computer.kind == "apple",
        warnings=tuple(warnings),
    )
