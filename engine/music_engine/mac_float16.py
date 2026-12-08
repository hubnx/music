"""On Macs, ACE-Step makes and decodes the sound in float32. In float16 the decoding halves and the
sound model speeds up, with no audible change; bfloat16 dipped audibly in the speed tests."""
import os

# ACE-Step's own switch for its Mac decoder, read when it builds the decoder at load time.
DECODER_SWITCH = "ACESTEP_MLX_VAE_FP16"


def ask_for_float16_decoder() -> None:
    """Call before loading the sound model."""
    os.environ[DECODER_SWITCH] = "1"


def decoder_is_float16(sound) -> bool:
    """ACE-Step quietly stays in float32 if its cast fails, so check what it built."""
    import mlx.core as mx

    return getattr(sound, "_mlx_vae_dtype", None) == mx.float16


def sound_model_in_float16(sound) -> None:
    """Rebuilds the Mac's sound model (ACE-Step's MLX DiT) from its float32 weights in float16."""
    import mlx.core as mx
    from acestep.models.mlx.dit_model import MLXDiTDecoder

    if not sound._init_mlx_dit():
        raise RuntimeError("ACE-Step's Mac sound model didn't rebuild")
    float16 = mx.float16
    decoder = sound.mlx_decoder
    decoder.set_dtype(float16)
    # Anything left in float32 turns the layers it meets back to float32, and the gain is lost: the
    # position tables (not parameters, so set_dtype skips them), the inputs and the time embeddings.
    # Timesteps go in as float32, for their precision.
    rope = decoder.rotary_emb
    rope._cos, rope._sin = rope._cos.astype(float16), rope._sin.astype(float16)
    mx.eval(decoder.parameters(), rope._cos, rope._sin)

    def decoder_call(own):
        def call(self, hidden_states, timestep, timestep_r, encoder_hidden_states, context_latents,
                 cache=None, use_cache=True):
            out, cache = own(self, hidden_states.astype(float16), timestep, timestep_r,
                             encoder_hidden_states.astype(float16), context_latents.astype(float16),
                             cache, use_cache)
            return out.astype(mx.float32), cache  # the sampler's steps stay in float32
        return call

    def time_embed_call(own):
        return lambda self, t: tuple(part.astype(float16) for part in own(self, t))

    _wrap(MLXDiTDecoder, decoder_call)
    _wrap(type(decoder.time_embed), time_embed_call)


def _wrap(cls, make):
    """Sets cls.__call__ to make(ACE-Step's own __call__), however often it is wrapped."""
    own = getattr(cls.__call__, "ace_step", cls.__call__)
    cls.__call__ = make(own)
    cls.__call__.ace_step = own
