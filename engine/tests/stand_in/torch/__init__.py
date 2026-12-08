import os
from types import SimpleNamespace

_device = os.environ.get("STAND_IN_DEVICE", "cuda")


def from_numpy(array):  # the array itself: the stand-in torchaudio works on NumPy
    return array


cuda = SimpleNamespace(is_available=lambda: _device == "cuda", get_device_name=lambda index=0: "Stand-in GPU",
                       empty_cache=lambda: None)
backends = SimpleNamespace(mps=SimpleNamespace(is_available=lambda: _device == "mps"))
version = SimpleNamespace(cuda="12.8")

# Torch's defaults, which ACE-Step's language model can leave at bfloat16 on the card (hearing.py › plain_torch_defaults).
float32, bfloat16 = "float32", "bfloat16"
_defaults = {"dtype": float32, "device": "cpu"}


def get_default_dtype():
    return _defaults["dtype"]


def set_default_dtype(dtype):
    _defaults["dtype"] = dtype


def get_default_device():
    return _defaults["device"]


def set_default_device(device):
    _defaults["device"] = device or "cpu"  # None: torch's own default, the processor
