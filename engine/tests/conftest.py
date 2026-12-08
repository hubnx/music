import pytest

from acestep import _stand_in
from music_engine.computer import Computer, Settings


@pytest.fixture(autouse=True)
def main_model_parts(monkeypatch):
    """music_engine/models.py shortens ACE-Step's list of main-model parts in place, once per engine
    process; each test starts from the whole list."""
    from acestep import model_downloader
    monkeypatch.setattr(model_downloader, "MAIN_MODEL_COMPONENTS", list(model_downloader.REPO_PARTS))


@pytest.fixture(autouse=True)
def no_size_lookups(monkeypatch):
    """The recognizer's size comes from OpenAI's servers (models._bytes_at): never asked in tests."""
    from music_engine import models
    monkeypatch.setattr(models, "_bytes_at", lambda url: 1_617_941_637)


@pytest.fixture(autouse=True)
def fresh_stand_in():
    """The stand-in's record of calls and of the lyrics made, fresh for each test: a hearing takes the
    lyrics of the song made first, which must be this test's."""
    _stand_in.calls.clear()
    _stand_in.LYRICS_MADE.clear()


@pytest.fixture
def calls():
    """The stand-in ACE-Step's calls, fresh for each test."""
    return _stand_in.calls


@pytest.fixture
def nvidia_settings() -> Settings:
    return Settings(tier="tier6b", offload=False, offload_sound_model=False, int8=False, compile=False,
                    text_model="acestep-5Hz-lm-0.6B", text_model_backend="vllm", text_model_on_card=True,
                    mac_float16=False, warnings=())


@pytest.fixture
def nvidia() -> Computer:
    return Computer("nvidia", "Stand-in GPU", 24.0)
