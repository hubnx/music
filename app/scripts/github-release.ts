/**
 * A version's GitHub Release, from launch: the downloads the website serves, the version's own lines from
 * src/shared/release-notes.ts, and each file's SHA-256. The README's download buttons open the newest one; installed
 * copies still update from the website, whose feeds stay the one source (docs/features/distribution.md › Decided).
 *
 *   pnpm exec node scripts/github-release.ts            prints what it would publish for package.json's version
 *   pnpm exec node scripts/github-release.ts --apply    publishes it, once the tag vX.Y.Z is pushed
 *
 * It refuses a private repo: until the split, hubnx/music is the private history that becomes hubnx/music-archive,
 * and a release made there would go with it.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { APP_NAME, WEBSITE_PAGES } from "../src/shared/app-api.ts";
import { RELEASE_NOTES } from "../src/shared/release-notes.ts";
import { LINUX_DEB, RELEASE_FILES } from "./release-files.ts";

const REPOSITORY = new URL(WEBSITE_PAGES.github).pathname.slice(1); // "hubnx/music"

/** Each download and the package folder it's built into (scripts/package.ts), in the order the release lists them. */
export const RELEASE_DOWNLOADS = (version: string) => [
  { target: "mac-arm64", file: RELEASE_FILES["mac-arm64"](version) },
  { target: "win-x64", file: RELEASE_FILES["win-x64"](version) },
  { target: "linux-x64", file: RELEASE_FILES["linux-x64"](version) },
  { target: "linux-x64", file: LINUX_DEB(version) },
] as const;

export interface Checksum {
  readonly file: string;
  readonly sha256: string;
}

export function releaseTitle(version: string): string {
  return `${APP_NAME} ${version}`;
}

export function releaseBody(version: string, checksums: readonly Checksum[]): string {
  const note = RELEASE_NOTES.find((each) => each.version === version);
  if (!note) throw new Error(`GITHUB_RELEASE_NO_NOTES: ${version} has no lines in release-notes.ts`);
  const [mac, windows, appImage, deb] = RELEASE_DOWNLOADS(version).map((download) => download.file);
  return [
    ...note.lines.map((line) => `- ${line}`),
    "",
    "## Download",
    "",
    `- **Mac** with an Apple chip: \`${mac}\``,
    `- **Windows**: \`${windows}\`, or the Microsoft Store (${WEBSITE_PAGES.download})`,
    `- **Linux**: \`${appImage}\`, which updates itself, or \`${deb}\` for apt`,
    "",
    `What your computer needs: ${WEBSITE_PAGES.computers}. Installed copies update themselves.`,
    "",
    "SHA-256:",
    "",
    "```",
    ...checksums.map(({ file, sha256 }) => `${sha256}  ${file}`),
    "```",
    "",
  ].join("\n");
}

async function sha256Of(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

async function main(): Promise<void> {
  const app = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const version: string = JSON.parse(readFileSync(path.join(app, "package.json"), "utf8")).version;
  const files = RELEASE_DOWNLOADS(version).map(({ target, file }) => path.join(app, "..", "local", "release", target, file));
  const missing = files.filter((file) => !existsSync(file));
  if (missing.length > 0) throw new Error(`GITHUB_RELEASE_MISSING_FILES: package them first: ${missing.join(", ")}`);
  const checksums = await Promise.all(files.map(async (file) => ({ file: path.basename(file), sha256: await sha256Of(file) })));
  const body = releaseBody(version, checksums);
  const tag = `v${version}`;
  if (!process.argv.includes("--apply")) {
    console.log(`${REPOSITORY} ${tag}: ${releaseTitle(version)}`);
    for (const file of files) console.log(`  ${path.basename(file)}  ${(statSync(file).size / 1e6).toFixed(1)} MB`);
    console.log(`\n${body}`);
    return;
  }
  const visibility = execFileSync("gh", ["repo", "view", REPOSITORY, "--json", "visibility", "--jq", ".visibility"], { encoding: "utf8" }).trim();
  if (visibility !== "PUBLIC") throw new Error(`GITHUB_RELEASE_REPO_PRIVATE: ${REPOSITORY} is ${visibility}; releases start in the public repo`);
  // --verify-tag: the release names a tag already pushed, never one gh would make from whatever the default branch holds.
  execFileSync("gh", ["release", "create", tag, ...files, "--repo", REPOSITORY, "--verify-tag", "--title", releaseTitle(version), "--notes-file", "-"],
    { input: body, stdio: ["pipe", "inherit", "inherit"] });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
