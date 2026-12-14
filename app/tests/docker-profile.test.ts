/**
 * Docker runs on this project's computers use colima's own profile, named music, never the default VM: another
 * project's deploys start and stop that one, and a hand `colima start` once failed a deploy (2026-12-13). A plain
 * `colima start` also moves the Mac-wide Docker context, which every other `docker` on this Mac reads. So every colima
 * call names the profile, a start keeps the context with `--activate=false`, and every docker call goes to the
 * profile's own socket.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repo = path.resolve(import.meta.dirname, "../..");
const SOCKET = "DOCKER_HOST=$music_docker";
const SOCKET_LINE = "music_docker=unix://$HOME/.colima/music/docker.sock";

/** Lines that run something: in Markdown only those inside code blocks; elsewhere every line but a comment. */
function commandLines(): { where: string; line: string }[] {
  const files = execFileSync("git", ["ls-files"], { cwd: repo, encoding: "utf8" }).split("\n")
    .filter((file) => /\.(md|sh|ts|py|mjs|ya?ml)$/.test(file) && !file.endsWith("docker-profile.test.ts"));
  const lines: { where: string; line: string }[] = [];
  for (const file of files) {
    let inBlock = false;
    readFileSync(path.join(repo, file), "utf8").split("\n").forEach((text, index) => {
      if (file.endsWith(".md")) {
        if (text.trimStart().startsWith("```")) inBlock = !inBlock;
        else if (inBlock) lines.push({ where: `${file}:${index + 1}`, line: text.replace(/#.*$/, "") });
      } else if (!/^\s*(#|\/\/|\*|\/\*)/.test(text)) {
        lines.push({ where: `${file}:${index + 1}`, line: text });
      }
    });
  }
  return lines;
}

describe("music's Docker never touches colima's default VM", () => {
  const lines = commandLines();

  it("names the music profile in every colima call", () => {
    const colima = lines.filter(({ line }) => /\bcolima\s+(start|stop|restart|delete|ssh|status)\b/.test(line));
    expect(colima.filter(({ line }) => !/\s(-p|--profile)[ =]music\b/.test(line))).toEqual([]);
  });

  it("starts the profile without moving the Mac-wide Docker context", () => {
    const starts = lines.filter(({ line }) => /\bcolima\s+start\b/.test(line));
    expect(starts.filter(({ line }) => !line.includes("--activate=false"))).toEqual([]);
    expect(lines.filter(({ line }) => /\bdocker\s+context\s+use\b/.test(line))).toEqual([]);
  });

  it("sends every docker call to the profile's socket", () => {
    const docker = lines.filter(({ line }) => /(^|[\s;&|(])docker\s+[a-z]/.test(line) || /["']docker["']\s*,/.test(line));
    expect(docker.filter(({ line }) => !line.includes(SOCKET))).toEqual([]);
    // The socket's one definition, wherever a docker call uses it (a tree without Docker runs has neither).
    if (docker.length > 0) expect(lines.some(({ line }) => line.includes(SOCKET_LINE))).toBe(true);
  });
});
