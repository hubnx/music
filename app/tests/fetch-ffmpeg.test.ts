/**
 * Fetching the pinned sound-only FFmpeg build (scripts/fetch-ffmpeg.ts): stops when builds.json has an empty digest,
 * refuses an archive whose SHA-256 differs from builds.json, and unpacks a verified local archive into
 * local/ffmpeg/<target>/. No network: a local file stands in.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { archiveName, fetchFfmpeg } from "../scripts/fetch-ffmpeg.ts";

let root = "";

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "fetch-ffmpeg-"));
  mkdirSync(path.join(root, "ffmpeg"), { recursive: true });
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

function writeBuilds(sha256: Record<string, string>): void {
  writeFileSync(
    path.join(root, "ffmpeg", "builds.json"),
    JSON.stringify({ version: "9.0.2", release: "ffmpeg-audio-9.0.2-1", sha256 }),
  );
}

function makeArchive(file: string, content: string): string {
  const stage = path.join(root, "stage");
  rmSync(stage, { recursive: true, force: true });
  mkdirSync(stage, { recursive: true });
  writeFileSync(path.join(stage, "BUILD.txt"), content);
  execFileSync("tar", ["-cf", file, "-C", stage, "."]);
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

it("stops with a clear error when builds.json has an empty digest", async () => {
  writeBuilds({ "linux-x64": "" });
  let downloaded = false;
  await expect(
    fetchFfmpeg("linux-x64", { root, download: () => { downloaded = true; } }),
  ).rejects.toThrow(/FFMPEG_UNPINNED[\s\S]*ffmpeg\/build\.sh[\s\S]*ffmpeg-audio-9\.0\.2-1/);
  expect(downloaded).toBe(false);
  expect(existsSync(path.join(root, "local", "ffmpeg", "linux-x64"))).toBe(false);
});

it("refuses an archive whose SHA-256 differs from builds.json", async () => {
  const standIn = path.join(root, "stand-in.tar.xz");
  const actual = makeArchive(standIn, "wrong build\n");
  const pinned = "0".repeat(64);
  writeBuilds({ "linux-x64": pinned });

  await expect(
    fetchFfmpeg("linux-x64", { root, download: (_url, destination) => copyFileSync(standIn, destination) }),
  ).rejects.toThrow(new RegExp(`FFMPEG_MISMATCH[\\s\\S]*${actual}[\\s\\S]*${pinned}`));
  expect(existsSync(path.join(root, "local", "ffmpeg", "linux-x64"))).toBe(false);
});

it("unpacks a verified archive into local/ffmpeg/<target>/ and reuses it on repeat calls", async () => {
  const standIn = path.join(root, archiveName("9.0.2", "linux-x64"));
  const pinned = makeArchive(standIn, "verified build\n");
  writeBuilds({ "linux-x64": pinned });

  let downloads = 0;
  const download = (_url: string, destination: string) => {
    downloads += 1;
    copyFileSync(standIn, destination);
  };
  const folder = await fetchFfmpeg("linux-x64", { root, download });
  expect(folder).toBe(path.join(root, "local", "ffmpeg", "linux-x64"));
  expect(readFileSync(path.join(folder, "BUILD.txt"), "utf8")).toBe("verified build\n");
  expect(readFileSync(path.join(folder, "sha256.txt"), "utf8")).toBe(pinned);
  expect(downloads).toBe(1);

  expect(await fetchFfmpeg("linux-x64", { root, download })).toBe(folder);
  expect(downloads).toBe(1);
});
