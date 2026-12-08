/**
 * Puts the pinned uv (engine/uv-version.txt) for a target into music/local/uv-for-app/<target>,
 * checked against the SHA-256 that uv publishes beside each archive. The app ships it to set the
 * engine up (engine/install.py).
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { appFolder } from "./start.ts";

export const UV_TARGETS = {
  "mac-arm64": "aarch64-apple-darwin",
  "mac-x64": "x86_64-apple-darwin",
  "win-x64": "x86_64-pc-windows-msvc",
  "win-store": "x86_64-pc-windows-msvc", // the Microsoft Store's package: the same Windows, packed as an MSIX
  "linux-x64": "x86_64-unknown-linux-gnu", // the AppImage and the .deb
} as const;
export type UvTarget = keyof typeof UV_TARGETS;

export async function fetchUv(target: UvTarget): Promise<string> {
  const music = path.resolve(appFolder, "..");
  const version = (await readFile(path.join(music, "engine", "uv-version.txt"), "utf8")).trim();
  const triple = UV_TARGETS[target];
  const folder = path.join(music, "local", "uv-for-app", target);
  const program = path.join(folder, target.startsWith("win") ? "uv.exe" : "uv");
  const stamp = path.join(folder, "version.txt");
  if (existsSync(program) && existsSync(stamp) && (await readFile(stamp, "utf8")) === version) return folder;

  const archiveName = `uv-${triple}.${target.startsWith("win") ? "zip" : "tar.gz"}`;
  const url = `https://github.com/astral-sh/uv/releases/download/${version}/${archiveName}`;
  const archive = Buffer.from(await (await required(url)).arrayBuffer());
  const expected = (await (await required(`${url}.sha256`)).text()).trim().split(/\s+/)[0];
  const actual = createHash("sha256").update(archive).digest("hex");
  if (actual !== expected) throw new Error(`uv ${version} for ${triple}: SHA-256 ${actual}, uv publishes ${expected}`);

  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  const saved = path.join(folder, archiveName);
  await writeFile(saved, archive);
  execFileSync("tar", ["-xf", saved, "-C", folder]); // bsdtar reads zip too, on macOS and Windows
  const unpacked = path.join(folder, `uv-${triple}`, path.basename(program));
  await rename(existsSync(unpacked) ? unpacked : path.join(folder, path.basename(program)), program);
  await rm(saved);
  await rm(path.join(folder, `uv-${triple}`), { recursive: true, force: true });
  await writeFile(stamp, version);
  return folder;
}

async function required(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} for ${url}`);
  return response;
}
