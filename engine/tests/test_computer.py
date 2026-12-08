from music_engine.computer import Computer, TierDefaults, settings_for


def tier(offload: bool, offload_sound_model: bool = False, small: bool = False) -> TierDefaults:
    return TierDefaults(tier="t", offload=offload, offload_sound_model=offload_sound_model, int8=small,
                        compile=small, text_model_backend="vllm", text_model_on_card=True)


def test_from_12_gb_the_models_stay_on_the_card():
    # The speed tests: 17–19 s with the models kept on a 12 GB card, 30–40 s with ACE-Step's moving
    settings = settings_for(Computer("nvidia", "card", 12.0), tier(offload=True, offload_sound_model=True))
    assert not settings.offload and not settings.offload_sound_model


def test_below_12_gb_ace_steps_moving_stays():
    # The speed tests: on 8 GB the models don't fit beside the text model, which never leaves the card
    settings = settings_for(Computer("nvidia", "card", 8.0), tier(offload=True, offload_sound_model=True, small=True))
    assert settings.offload and settings.offload_sound_model
    assert settings.int8 and settings.compile and settings.warnings == ()


def test_smaller_than_tested_computers_get_a_warning():
    assert settings_for(Computer("nvidia", "card", 6.0), tier(offload=True)).warnings == ("untested_small_card",)
    assert settings_for(Computer("apple", "M1", 8.0), tier(offload=False)).warnings == ("untested_small_mac",)


def test_macs_make_and_decode_the_sound_in_float16():
    settings = settings_for(Computer("apple", "Apple M3 Pro", 36.0), tier(offload=False))
    assert settings.mac_float16 and settings.warnings == ()
    assert not settings_for(Computer("nvidia", "card", 24.0), tier(offload=False)).mac_float16


def test_the_text_model_is_the_one_timed():
    assert settings_for(Computer("nvidia", "card", 24.0), tier(offload=False)).text_model == "acestep-5Hz-lm-0.6B"
