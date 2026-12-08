/**
 * The packages' file names (scripts/package.ts), which the website links and uploads
 * (../site/src/downloads.ts, and the site's hosting): no spaces, so their web addresses stay plain.
 * Run directly, it prints what a release uploads for the published targets:
 *   pnpm exec node scripts/release-files.ts      "file <path>" lines, then "feed <path>" lines last
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { APP_NAME } from "../src/shared/app-api.ts";

/** The names' first part: the app's name, its space a hyphen ("hubnx-Music"); Songbrew until 0.1.45. */
export const STEM = APP_NAME.replaceAll(" ", "-");

/** What the installed program's folder and file are called where the system names them after it: no space, so no
 * engine path the app starts from has one (the rename, 2026-11-19), while menus, shortcuts and the window say
 * APP_NAME. Windows: %LOCALAPPDATA%\Programs\songbrew\hubnx-music.exe (electron-builder names the folder after
 * package.json's name, which stays, so an update installs where the last one was: the Windows update check,
 * 2026-11-20). Linux's .deb: /opt/hubnx-music (named after the product, so the Linux build's product name is this),
 * its command and launcher still named songbrew, which installed copies and apt know it by. The Mac's bundle keeps the
 * space: Finder shows its file's name, and check-package.ts and check-sandbox.ts run its engine from that path. */
export const INSTALLED_NAME = "hubnx-music";
export const LINUX_COMMAND = "songbrew";

/** The Microsoft Store package's application id: letters only, fixed with the package's identity. */
export const STORE_APPLICATION_ID = "Songbrew";

/** Where the website serves every release, and where installed copies look for a newer one. */
export const RELEASE_URL = "https://music.hubnx.com/download/";

/** What the website offers; the Intel Mac build is a packaging check only. */
export const PUBLISHED = ["mac-arm64", "win-x64", "linux-x64"] as const;

/** What people download. */
export const RELEASE_FILES = {
  "mac-arm64": (version: string) => `${STEM}-${version}-arm64.dmg`,
  "mac-x64": (version: string) => `${STEM}-${version}-x64.dmg`,
  "win-x64": (version: string) => `${STEM}-Setup-${version}.exe`,
  "win-store": (version: string) => `${STEM}-${version}-store.appx`, // uploaded to Partner Center, never to the site
  "linux-x64": (version: string) => `${STEM}-${version}-x86_64.AppImage`, // updates itself; the .deb beside it doesn't
} as const;

/** The Mac App Store's package, as uploaded to Apple: its version, and the build Apple tells uploads apart
 * by, never sent twice (scripts/package.ts › storeBuild). */
export const MAS_PACKAGE = (version: string, build: string) => `${STEM}-${version}-${build}.pkg`;

/** Linux's other download: a .deb, which the system's package manager installs and updates. */
export const LINUX_DEB = (version: string) => `${STEM}-${version}-amd64.deb`;

/** What installed copies update from, beside each download (electron-updater, electron/updates.ts):
 * the Mac's update is a zip, the format its updater reads; Windows' is the installer itself, and
 * Linux's the AppImage, whose blockmap is inside it. Each has a blockmap, for downloading only what
 * changed, and a feed naming the newest version; Linux's names the .deb too, which goes up with it. */
export const UPDATE_FILES = {
  "mac-arm64": (version: string) => ({ files: [`${STEM}-${version}-arm64.zip`, `${STEM}-${version}-arm64.zip.blockmap`], feed: "latest-mac.yml" }),
  "win-x64": (version: string) => ({ files: [`${RELEASE_FILES["win-x64"](version)}.blockmap`], feed: "latest.yml" }),
  "linux-x64": (version: string) => ({ files: [LINUX_DEB(version)], feed: "latest-linux.yml" }),
} as const;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const app = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const version: string = JSON.parse(readFileSync(path.join(app, "package.json"), "utf8")).version;
  const release = (target: string, name: string) => path.join(app, "..", "local", "release", target, name);
  const lines = PUBLISHED.flatMap((target) => [RELEASE_FILES[target](version), ...UPDATE_FILES[target](version).files]
    .map((name) => `file ${release(target, name)}`));
  // The feeds last: an installed copy must never see a version whose files aren't up yet.
  console.log([...lines, ...PUBLISHED.map((target) => `feed ${release(target, UPDATE_FILES[target](version).feed)}`)].join("\n"));
}
