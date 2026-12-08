/**
 * A version's GitHub Release (scripts/github-release.ts): its body carries the version's own lines, names each
 * download, and lists checksums in the form `shasum -c` reads.
 */
import { expect, it } from "vitest";
import { RELEASE_NOTES } from "../src/shared/release-notes.ts";
import { RELEASE_DOWNLOADS, releaseBody, releaseTitle } from "../scripts/github-release.ts";

const newest = RELEASE_NOTES[0]!;
const checksums = RELEASE_DOWNLOADS(newest.version).map(({ file }, index) => ({ file, sha256: String(index).repeat(64) }));
const body = releaseBody(newest.version, checksums);

it("opens with the version's own lines, as What's new shows them", () => {
  expect(body.startsWith(newest.lines.map((line) => `- ${line}`).join("\n"))).toBe(true);
  expect(releaseTitle(newest.version)).toBe(`hubnx Music ${newest.version}`);
});

it("names every download and lists its checksum as shasum -c reads it", () => {
  for (const { file, sha256 } of checksums) {
    expect(body).toContain(`\`${file}\``);
    expect(body).toContain(`\n${sha256}  ${file}\n`);
  }
});

it("refuses a version with no lines", () => {
  expect(() => releaseBody("9.9.9", checksums)).toThrow("GITHUB_RELEASE_NO_NOTES");
});
