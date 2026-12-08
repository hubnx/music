/**
 * The Homebrew cask (scripts/homebrew-cask.ts): it points at the disk image the website serves for that version, and
 * its zap never touches the person's songs. Homebrew's own style, audit and livecheck passed on it (2026-11-30).
 */
import { expect, it } from "vitest";
import { APP_NAME, DATA_FOLDER_NAME } from "../src/shared/app-api.ts";
import { homebrewCask } from "../scripts/homebrew-cask.ts";
import { RELEASE_FILES, RELEASE_URL } from "../scripts/release-files.ts";

const sha256 = "a".repeat(64);
const cask = homebrewCask({ version: "1.2.3", sha256 });

it("downloads the disk image the website serves for the cask's version", () => {
  const url = /url "([^"]+)"/.exec(cask)![1]!.replace("#{version}", "1.2.3");
  expect(url).toBe(RELEASE_URL + RELEASE_FILES["mac-arm64"]("1.2.3"));
  expect(cask).toContain(`version "1.2.3"`);
  expect(cask).toContain(`sha256 "${sha256}"`);
  expect(cask).toContain(`app "${APP_NAME}.app"`);
});

it("leaves updating to the app and installs only on Apple chips", () => {
  expect(cask).toContain("auto_updates true");
  expect(cask).toContain("depends_on arch: :arm64");
});

it("zaps the engine's data but never the songs in the Music folder", () => {
  const zap = /zap trash: \[([^\]]*)\]/.exec(cask)![1]!;
  expect(zap).toContain(`~/Library/Application Support/${DATA_FOLDER_NAME}`);
  expect(zap).not.toMatch(/~\/Music/);
  expect(zap.match(/"~\/Library\//g)).toHaveLength(zap.match(/"/g)!.length / 2);
});

it("refuses a version or checksum Homebrew would choke on", () => {
  expect(() => homebrewCask({ version: "1.2", sha256 })).toThrow("HOMEBREW_CASK_VERSION");
  expect(() => homebrewCask({ version: "1.2.3", sha256: "A".repeat(64) })).toThrow("HOMEBREW_CASK_CHECKSUM");
});
