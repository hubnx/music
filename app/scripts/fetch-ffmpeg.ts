/**
 * Puts the pinned sound-only FFmpeg build for a target into music/local/ffmpeg/<target>: ffmpeg, ffprobe,
 * COPYING.LGPLv2.1, COPYING.lame, COPYING.opus and BUILD.txt. A build is accepted only with the SHA-256 pinned in
 * ffmpeg/builds.json: one already built on this machine (local/ffmpeg-build/out, from ffmpeg/build.sh) or the one
 * published on this repo's release.
 *
 *   pnpm exec node scripts/fetch-ffmpeg.ts <mac-arm64|mac-x64|win-x64|linux-x64>
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, renameSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WEBSITE_PAGES } from "../src/shared/app-api.ts";
import { appFolder } from "./start.ts";

export const FFMPEG_TARGETS = ["mac-arm64", "mac-x64", "win-x64", "linux-x64"] as const;
export type FfmpegTarget = (typeof FFMPEG_TARGETS)[number];

const music = path.resolve(appFolder, "..");
const REPOSITORY = new URL(WEBSITE_PAGES.github).pathname.slice(1); // "hubnx/music"

export interface Builds {
  version: string;
  release: string;
  sha256: Partial<Record<FfmpegTarget, string>>;
}

export interface FetchFfmpegOptions {
  /** Repo root holding ffmpeg/builds.json and local/ (defaults to this repo; tests pass a temp folder). */
  root?: string;
  /** Downloads one release archive to destination (defaults to curl; tests pass a local file stand-in). */
  download?: (url: string, destination: string) => void;
}

export async function readBuilds(root = music): Promise<Builds> {
  return JSON.parse(await readFile(path.join(root, "ffmpeg", "builds.json"), "utf8")) as Builds;
}

export function archiveName(version: string, target: FfmpegTarget): string {
  return `ffmpeg-audio-${version}-${target}.tar.xz`;
}

export function releaseAssetUrl(release: string, name: string): string {
  return `https://github.com/${REPOSITORY}/releases/download/${release}/${name}`;
}

function downloadReleaseAsset(url: string, destination: string): void {
  const part = `${destination}.part`;
  execFileSync("curl", ["-fsSL", "--retry", "3", "-o", part, url], { stdio: "inherit" });
  renameSync(part, destination);
}

/** The folder the target's FFmpeg is in, fetched and unpacked if it isn't there at the pinned build already. */
export async function fetchFfmpeg(target: FfmpegTarget, options: FetchFfmpegOptions = {}): Promise<string> {
  const root = options.root ?? music;
  const builds = await readBuilds(root);
  const pinned = builds.sha256[target];
  if (!pinned) {
    throw new Error(
      `FFMPEG_UNPINNED: no ${target} build is pinned in ffmpeg/builds.json; build it with ffmpeg/build.sh, publish it to release ${builds.release}, and pin its SHA-256 first`,
    );
  }
  const folder = path.join(root, "local", "ffmpeg", target);
  const stamp = path.join(folder, "sha256.txt");
  if (existsSync(stamp) && (await readFile(stamp, "utf8")) === pinned) return folder;

  const name = archiveName(builds.version, target);
  const built = path.join(root, "local", "ffmpeg-build", "out", name);
  const downloads = path.join(root, "local", "ffmpeg-build", "downloads");
  let archive = built;
  if (!existsSync(built) || sha256(await readFile(built)) !== pinned) {
    await mkdir(downloads, { recursive: true });
    archive = path.join(downloads, name);
    (options.download ?? downloadReleaseAsset)(releaseAssetUrl(builds.release, name), archive);
  }
  const actual = sha256(await readFile(archive));
  if (actual !== pinned) throw new Error(`FFMPEG_MISMATCH: ${name} has SHA-256 ${actual}, ffmpeg/builds.json pins ${pinned}`);

  await rm(folder, { recursive: true, force: true }); // each run replaces its own folder: old and new never mix
  await mkdir(folder, { recursive: true });
  // A relative path, run from the folder: GNU tar (Git Bash's, on GitHub's Windows) reads "D:\…" as a remote host.
  // Plain -xf auto-detects xz on macOS, Linux and Windows, and lets tests use an uncompressed local tar without xz.
  execFileSync("tar", ["-xf", path.relative(folder, archive)], { cwd: folder });
  await writeFile(stamp, pinned);
  return folder;
}

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const target = process.argv[2] as FfmpegTarget;
  if (!FFMPEG_TARGETS.includes(target)) throw new Error(`pnpm exec node scripts/fetch-ffmpeg.ts ${FFMPEG_TARGETS.join(" | ")}`);
  console.log(`FFmpeg for ${target}: ${await fetchFfmpeg(target)}`);
}
