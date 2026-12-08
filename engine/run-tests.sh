#!/usr/bin/env bash
# Runs the engine's tests against the stand-in ACE-Step in tests/stand_in; no graphics card needed.
# uv, its cache and Python stay in music/local, which git ignores.
set -euo pipefail
engine=$(cd "$(dirname "$0")" && pwd)
local_dir="$engine/../local"
uv="$local_dir/tools/uv"
if [[ ! -x $uv ]]; then
  mkdir -p "$local_dir/tools"
  curl -LsSf "https://astral.sh/uv/$(cat "$engine/uv-version.txt")/install.sh" | env UV_UNMANAGED_INSTALL="$local_dir/tools" sh
fi
export UV_CACHE_DIR="$local_dir/uv-cache" UV_PYTHON_INSTALL_DIR="$local_dir/python"
cd "$engine"
exec "$uv" tool run --python 3.12 --from 'pytest==8.4.2' --with-requirements tests/stand_in/requirements.txt pytest "$@"
