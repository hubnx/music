#!/usr/bin/env bash
# Builds the sound-only FFmpeg the app carries, for one target, from pinned sources: ffmpeg and ffprobe, static,
# LGPL-2.1-or-later with LAME (libmp3lame, LGPL, encoder only) and libopus (BSD), and nothing else outside FFmpeg's
# own code. No GPL components, no video codecs or scaling, no ffplay, no network protocols (the app only reads and
# writes local files).
#
#   ffmpeg/build.sh <mac-arm64|mac-x64|linux-x64|win-x64> <output folder>
#
# Mac targets build on macOS (Apple's clang cross-compiles whichever Mac arch isn't native). linux-x64 and win-x64
# build on Ubuntu (win-x64 cross-compiled with mingw-w64), in .github/workflows/ffmpeg.yml.
# The output is ffmpeg-audio-<version>-<target>.tar.xz holding ffmpeg, ffprobe, COPYING.LGPLv2.1, COPYING.lame,
# COPYING.opus and BUILD.txt (the sources with their SHA-256 and the configure line); the sources themselves are
# published beside each release.
set -euo pipefail

# Bash reads a script as it runs: an edit made to this file mid-build can change what the build runs next.
# So it runs from a copy of itself, and this file can be edited while a build goes on.
if [ -z "${FFMPEG_BUILD_COPY:-}" ]; then
  copy="$(mktemp -t ffmpeg-build.XXXXXX)"
  cp "$0" "$copy"
  FFMPEG_BUILD_COPY="$copy" FFMPEG_BUILD_HERE="$(cd "$(dirname "$0")" && pwd)" exec bash "$copy" ${1+"$@"}
fi
trap 'rm -f "$FFMPEG_BUILD_COPY"' EXIT

target="${1:?target: mac-arm64, mac-x64, linux-x64 or win-x64}"
case "$target" in
  mac-arm64|mac-x64|linux-x64|win-x64) ;;
  *) echo "unknown target: $target" >&2; exit 1 ;;
esac
output="$(mkdir -p "${2:?output folder}" && cd "$2" && pwd)"
here="$FFMPEG_BUILD_HERE"
work="${FFMPEG_WORK:-$here/../local/ffmpeg-build}"

# The pins: change one, and its SHA-256 with it (app/scripts/fetch-ffmpeg.ts then pins the new builds' own).
FFMPEG_VERSION=9.0.2
FFMPEG_SHA256=8c3850283eb25fa026482078a04051e0be17347b09ef81a0849bec15a96e002e
LAME_VERSION=4.0
LAME_SHA256=3df5124d5ad3a98312ffd7ba6a9b36230e4f8a3e66d3ce0f425e336c32d216eb
OPUS_VERSION=1.6.1
OPUS_SHA256=6ffcb593207be92584df15b32466ed64bbec99109f007c82205f0194572411a1
MAC_MINIMUM=12.0 # Electron 45's own minimum

sources="$work/sources"
mkdir -p "$sources"

fetch() { # url file sha256
  local file="$sources/$2"
  if [ ! -f "$file" ]; then
    curl -fsSL --retry 3 -o "$file.part" "$1"
    mv "$file.part" "$file"
  fi
  local actual
  actual="$(shasum -a 256 "$file" | cut -d' ' -f1)"
  if [ "$actual" != "$3" ]; then
    echo "FFMPEG_SOURCE_MISMATCH: $2 has SHA-256 $actual, pinned $3" >&2
    exit 1
  fi
}

fetch "https://ffmpeg.org/releases/ffmpeg-$FFMPEG_VERSION.tar.xz" "ffmpeg-$FFMPEG_VERSION.tar.xz" "$FFMPEG_SHA256"
fetch "https://downloads.sourceforge.net/project/lame/lame/$LAME_VERSION/lame-$LAME_VERSION.tar.gz" "lame-$LAME_VERSION.tar.gz" "$LAME_SHA256"
fetch "https://downloads.xiph.org/releases/opus/opus-$OPUS_VERSION.tar.gz" "opus-$OPUS_VERSION.tar.gz" "$OPUS_SHA256"

build="$work/build/$target"
prefix="$build/prefix"
rm -rf "$build" # each run replaces its own folder: old and new objects never mix
mkdir -p "$build" "$prefix"
jobs="${FFMPEG_JOBS:-$(getconf _NPROCESSORS_ONLN)}"

case "$target" in
  mac-arm64|mac-x64)
    arch="${target#mac-}"; [ "$arch" = x64 ] && arch=x86_64
    host="$([ "$arch" = arm64 ] && echo aarch64-apple-darwin || echo x86_64-apple-darwin)"
    sdk="$(xcrun --show-sdk-path)"
    export CC="clang -arch $arch -isysroot $sdk -mmacosx-version-min=$MAC_MINIMUM"
    export CXX="clang++ -arch $arch -isysroot $sdk -mmacosx-version-min=$MAC_MINIMUM"
    cross=()
    if [ "$arch" != "$(uname -m)" ]; then
      cross=(--enable-cross-compile --arch="$([ "$arch" = arm64 ] && echo aarch64 || echo x86_64)" --target-os=darwin)
    fi
    system=(--extra-ldflags="-mmacosx-version-min=$MAC_MINIMUM")
    host_flag=(--host="$host")
    exe=""
    ;;
  linux-x64)
    export CC=gcc CXX=g++
    cross=(); host_flag=(); exe=""
    system=(--extra-libs=-lm)
    ;;
  win-x64)
    export CC=x86_64-w64-mingw32-gcc CXX=x86_64-w64-mingw32-g++
    cross=(--enable-cross-compile --arch=x86_64 --target-os=mingw32 --cross-prefix=x86_64-w64-mingw32-)
    system=(--extra-ldflags=-static)
    host_flag=(--host=x86_64-w64-mingw32)
    exe=".exe"
    ;;
  *) echo "unknown target: $target" >&2; exit 1 ;;
esac

export PKG_CONFIG_PATH="$prefix/lib/pkgconfig"
export PKG_CONFIG_LIBDIR="$prefix/lib/pkgconfig" # only what we built: never a library this machine happens to have

echo "== lame"
tar -xzf "$sources/lame-$LAME_VERSION.tar.gz" -C "$build"
# --disable-decoder omits LAME's mpglib (GPL); FFmpeg uses its own LGPL mp3 decoders.
(cd "$build/lame-$LAME_VERSION" && ./configure --prefix="$prefix" --enable-static --disable-shared --disable-frontend --disable-decoder --with-pic ${host_flag[@]+"${host_flag[@]}"} && make -j"$jobs" && make install)

echo "== opus"
tar -xzf "$sources/opus-$OPUS_VERSION.tar.gz" -C "$build"
(cd "$build/opus-$OPUS_VERSION" && ./configure --prefix="$prefix" --enable-static --disable-shared --disable-doc --disable-extra-programs --with-pic ${host_flag[@]+"${host_flag[@]}"} && make -j"$jobs" && make install)

echo "== ffmpeg"
tar -xJf "$sources/ffmpeg-$FFMPEG_VERSION.tar.xz" -C "$build"
# --pkg-config: the plain one, which honors PKG_CONFIG_LIBDIR; a cross-compile would otherwise run Ubuntu's
# x86_64-w64-mingw32-pkg-config, which looks only in mingw's own folder and never finds what we built.
# libpostproc was dropped in FFmpeg 8.0 (and was GPL-only), so --disable-postproc is omitted.
configure=(--prefix="$prefix" --pkg-config=pkg-config --pkg-config-flags=--static --enable-static --disable-shared
  --enable-libmp3lame --enable-libopus
  --disable-everything
  --disable-network --disable-autodetect --disable-doc --disable-ffplay --disable-avdevice --disable-swscale --disable-debug
  --enable-protocol=file,pipe
  --enable-demuxer=wav,w64,aiff,flac,mp3,mov,aac,ogg,matroska,caf,pcm_f32le,pcm_s16le
  '--enable-decoder=pcm_*' '--enable-decoder=mp3*' --enable-decoder=flac,aac,alac,vorbis,opus,libopus
  --enable-encoder=pcm_s16le,pcm_s24le,pcm_f32le,flac,aac,libmp3lame,libopus
  --enable-muxer=wav,flac,ipod,mp3,ogg,opus,pcm_f32le,null
  --enable-filter=aresample,aformat,anull,abuffer,abuffersink,volume,afade,atrim,concat,ebur128,astats,silencedetect,alimiter,loudnorm
  --enable-parser=aac,flac,mpegaudio,opus,vorbis
  --extra-cflags="-I$prefix/include" --extra-ldflags="-L$prefix/lib"
  ${cross[@]+"${cross[@]}"} ${system[@]+"${system[@]}"})
if ! (cd "$build/ffmpeg-$FFMPEG_VERSION" && ./configure --cc="$CC" --cxx="$CXX" "${configure[@]}"); then
  tail -40 "$build/ffmpeg-$FFMPEG_VERSION/ffbuild/config.log" >&2 # why configure refused, where no one can open the file
  exit 1
fi
(cd "$build/ffmpeg-$FFMPEG_VERSION" && make -j"$jobs" && make install)

echo "== pack"
pack="$build/pack"
mkdir -p "$pack"
cp "$prefix/bin/ffmpeg$exe" "$prefix/bin/ffprobe$exe" "$pack/"
cp "$build/ffmpeg-$FFMPEG_VERSION/COPYING.LGPLv2.1" "$pack/"
cp "$build/lame-$LAME_VERSION/COPYING" "$pack/COPYING.lame"
cp "$build/opus-$OPUS_VERSION/COPYING" "$pack/COPYING.opus"
{
  echo "FFmpeg $FFMPEG_VERSION (sound-only) for $target, built by hubnx Music's ffmpeg/build.sh on $(date -u +%Y-%m-%d)."
  echo "License: LGPL version 2.1 or later (COPYING.LGPLv2.1), with LAME (LGPL-2.0-or-later, COPYING.lame) and libopus (BSD-3-Clause, COPYING.opus)."
  echo "The sources are published beside each ffmpeg-audio release."
  echo
  echo "Sources:"
  echo "  ffmpeg-$FFMPEG_VERSION.tar.xz  sha256 $FFMPEG_SHA256  https://ffmpeg.org/releases/"
  echo "  lame-$LAME_VERSION.tar.gz  sha256 $LAME_SHA256  https://downloads.sourceforge.net/project/lame/lame/$LAME_VERSION/"
  echo "  opus-$OPUS_VERSION.tar.gz  sha256 $OPUS_SHA256  https://downloads.xiph.org/releases/opus/"
  echo
  echo "Configure: ${configure[*]}"
} > "$pack/BUILD.txt"
archive="$output/ffmpeg-audio-$FFMPEG_VERSION-$target.tar.xz"
tar -cJf "$archive" -C "$pack" .
shasum -a 256 "$archive"
