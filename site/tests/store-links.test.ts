/**
 * The Mac card links the Mac App Store's copy under its download button (live 2026-12-15), from the one address in
 * app-api.ts › WEBSITE_PAGES, so a rewrite of the cards can't drop it unseen. The cards are read from the release's
 * packages, so this runs where they are (the release's own machine).
 */
import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import { WEBSITE_PAGES } from "../../app/src/shared/app-api.ts";
import { releaseFiles, renderDownloads } from "../src/downloads.ts";

it.runIf(releaseFiles().every((file) => existsSync(file)))("the Mac card links the Mac App Store under its button", () => {
  const mac = renderDownloads().split("<section").find((card) => card.includes('data-system="mac"'));
  expect(mac).toBeDefined();
  const button = mac!.indexOf("Download for Mac");
  const store = mac!.indexOf(`href="${WEBSITE_PAGES.macAppStore}"`);
  expect(button).toBeGreaterThan(-1);
  expect(store).toBeGreaterThan(button);
  expect(mac).toContain("or get it from the Mac App Store");
});
