/**
 * The screen watch every check on the maintainer's Mac runs (scripts/start.ts › watchFrontmost): it knows our app only by
 * these ids, so an id it doesn't list would let a check that took the screen pass blind (hubnx Agent's update checks,
 * 2026-11-20). check-package.ts and check-sandbox.ts check each built copy's Info.plist against the same list.
 */
import path from "node:path";
import { expect, it } from "vitest";
import { APP_ID } from "../src/shared/app-api.ts";
import { appFolder, OUR_APPS, ours } from "../scripts/start.ts";

it("knows the packaged app and the store copy's sandbox check by the app's one id", () => {
  expect(OUR_APPS).toEqual([APP_ID, `${APP_ID}.check`]);
  expect(ours({ id: APP_ID, bundle: "/Applications/hubnx Music.app" })).toBe(true);
  expect(ours({ id: `${APP_ID}.check`, bundle: "/tmp/copy/hubnx Music.app" })).toBe(true);
});

it("counts Electron's own app as ours only when it runs from this repo, not another chat's", () => {
  const electron = path.join(appFolder, "node_modules", "electron", "dist", "Electron.app");
  expect(ours({ id: "com.github.Electron", bundle: electron })).toBe(true);
  expect(ours({ id: "com.github.Electron", bundle: "/Users/someone/other-app/node_modules/electron/dist/Electron.app" })).toBe(false);
  expect(ours({ id: "com.apple.finder", bundle: "/System/Library/CoreServices/Finder.app" })).toBe(false);
});
