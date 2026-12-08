import os
from types import SimpleNamespace


def get_gpu_config():
    memory = float(os.environ.get("STAND_IN_MEMORY_GB", "24"))
    small = memory < 12
    return SimpleNamespace(tier=f"stand-in {memory:g} GB", gpu_memory_gb=memory, offload_to_cpu_default=memory < 20,
                           offload_dit_to_cpu_default=small, quantization_default=small, compile_model_default=small,
                           recommended_backend="vllm", available_lm_models=["acestep-5Hz-lm-0.6B"])


def set_global_gpu_config(gpu):
    pass


def resolve_lm_backend(backend, gpu):
    return backend
