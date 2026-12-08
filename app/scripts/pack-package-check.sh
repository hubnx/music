#!/usr/bin/env bash
# Copies what scripts/check-package.ts needs on a machine without the repo into the folder given, laid
# out as in the repo: the app's scripts and the code they import, what the check compares a package with
# (ACE-Step's pin, the lyrics filter's word lists, LAME's file) and playwright-core at the version this
# Mac uses. Whole folders, so a check that imports one more file still runs there. Used by the Linux
# check (engine/check_linux_app.py).
set -euo pipefail
music=$(cd "$(dirname "$0")/../.." && pwd)
out=$1
rm -rf "$out"
mkdir -p "$out/app/node_modules/@breezystack" "$out/engine/music_engine"
cp -R "$music/app/scripts" "$music/app/src" "$music/app/electron" "$out/app/"
cp "$music/engine/ace-step.json" "$out/engine/"
cp -R "$music/engine/music_engine/blocked_words" "$out/engine/music_engine/"
cp -R "$(cd "$music/app/node_modules/playwright-core" && pwd -P)" "$out/app/node_modules/playwright-core"
cp -R "$(cd "$music/app/node_modules/@breezystack/lamejs" && pwd -P)" "$out/app/node_modules/@breezystack/lamejs"
echo '{ "type": "module", "private": true }' > "$out/app/package.json"
