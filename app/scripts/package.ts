/**
 * Packages the app into music/local/release: `pnpm package mac-arm64` (the .dmg for Apple chips),
 * `mas-arm64` (the Mac App Store's .pkg, sandboxed, carrying its Python and packages: carried-python.ts),
 * `mas-x64` (its Intel copy, unsigned, which scripts/check-sandbox.ts signs for this Mac and runs sandboxed),
 * `mac-x64` (an Intel build, for checking the packaging and the updates on this Mac; the engine refuses
 * Intel Macs), `win-x64` (the installer), `win-store` (the Microsoft Store's MSIX, unsigned, as the
 * Store signs it: electron-builder packs one only on Windows, so .github/workflows/windows-store.yml
 * makes it) or `linux-x64` (an AppImage and a .deb). Into local/release only from a commit, building the app from it
 * first (scripts/committed-tree.ts); packageApp with its own output folder (the update checks) needs `pnpm build` first.
 *
 * The Mac builds are signed with HubNX's Developer ID and notarized by Apple, their disk images too, so
 * macOS opens them with no warning; the Intel one too, so that scripts/check-update.ts checks updates as a
 * release makes them.
 * Windows still warns about a new app: it has no certificate yet (docs/features/distribution.md › Backlog).
 */
import { execFile, execFileSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { promisify } from "node:util";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Arch, build, Platform } from "electron-builder";
import { MICROSOFT_STORE_IDENTITY } from "../electron/microsoft-store.ts";
import { ACE_STEP_ARCHIVE, APP_ID, APP_NAME, WEBSITE_PAGES } from "../src/shared/app-api.ts";
import { feedText, RELEASE_NOTES, type ReleaseNote } from "../src/shared/release-notes.ts";
import { buildCarriedPython, carriedFolder, type Carried, type CarriedArch } from "./carried-python.ts";
import { committedTree } from "./committed-tree.ts";
import { fetchUv, UV_TARGETS, type UvTarget } from "./fetch-uv.ts";
import { INSTALLED_NAME, LINUX_COMMAND, LINUX_DEB, MAS_PACKAGE, RELEASE_FILES, RELEASE_URL, STORE_APPLICATION_ID } from "./release-files.ts";
import { appFolder } from "./start.ts";

const music = path.resolve(appFolder, "..");
const local = path.join(music, "local");
// HubNX's Developer ID certificate in this Mac's keychain, and the App Store Connect key that notarizes
// (neither ID is a secret; the key file is, and it stays in ~/.appstoreconnect, never in the repo).
const APPLE = {
  identity: "HubNX, Inc. (HK389YH5KK)",
  apiKey: path.join(homedir(), ".appstoreconnect", "private_keys", "AuthKey_D7CYG6GV99.p8"),
  apiKeyId: "D7CYG6GV99",
  apiIssuer: "1406f232-2ba0-4ad9-97ea-c6181f48c887", // gitleaks:allow: an ID Apple says isn't secret; the key file is
};

// The Mac App Store's builds (docs/features/distribution.md › The store copies): for the store, and the Intel copy
// that checks the sandbox on this Mac. They carry Python in place of uv, so they need none.
const STORE_MAC_TARGETS = { "mas-arm64": "arm64", "mas-x64": "x64" } as const satisfies Record<string, CarriedArch>;
type StoreMacTarget = keyof typeof STORE_MAC_TARGETS;
export type PackageTarget = UvTarget | StoreMacTarget;
// The maintainer's Mac App Store profile (docs/features/distribution.md › Mac signing), to 2027-11-05; its certificate is
// this Mac's Apple Distribution.
const STORE_PROFILE = path.join(local, "store", "mac", "Songbrew.provisionprofile");
const STORE_SIGNER = "Apple Distribution: HubNX, Inc. (HK389YH5KK)";

// What macOS shows when it asks whether the app may use the local network.
const LOCAL_NETWORK_USE = `${APP_NAME} uses your local network only when you press Send to your phone, so your phone can play and save your songs from this Mac.`;

export interface PackageOptions {
  /** package.json's unless given: scripts/check-update.ts builds an older and a newer copy. */
  version?: string;
  /** Where installed copies look for updates: the website unless given; a server on this Mac for check-update.ts. */
  releaseUrl?: string;
  /** Where the packages land, cleared first: music/local/release/<target> unless given. */
  output?: string;
  /** What each version changes, which the feed carries: release-notes.ts's unless given (check-update.ts's own). */
  notes?: readonly ReleaseNote[];
}

/** Builds one target's packages and returns the folder they're in. */
export async function packageApp(target: PackageTarget, options: PackageOptions = {}): Promise<string> {
  // What lands in local/release ships (the website's downloads, the stores' packages), so it is made from a commit, and
  // the app is built here from that commit, never taken from an earlier build's dist/. The update checks package into
  // their own folders from whatever is checked out; a GitHub runner's checkout is the pushed commit, its own steps
  // having built the app.
  if (options.output === undefined && !process.env.GITHUB_ACTIONS) {
    console.log(`packaging ${target} from ${committedTree(`the ${target} package`)}`);
    execFileSync("pnpm", ["build"], { cwd: appFolder, stdio: "inherit" });
  }
  const version = options.version ?? (JSON.parse(readFileSync(path.join(appFolder, "package.json"), "utf8")) as { version: string }).version;
  const output = options.output ?? path.join(local, "release", target);
  const storeMac = Object.hasOwn(STORE_MAC_TARGETS, target) ? target as StoreMacTarget : null;
  const uv = storeMac ? null : await fetchUv(target as UvTarget);
  // ACE-Step's code at the commit the engine runs, checked against its SHA-256, run by this Mac's uv.
  const aceStepCode = execFileSync(path.join(local, "tools", "uv"),
    ["run", "--no-project", "--python", "3.12", path.join(music, "engine", "fetch_ace_step.py"), path.join(local, "ace-step")],
    { encoding: "utf8", env: { ...process.env, UV_CACHE_DIR: path.join(local, "uv-cache"), UV_PYTHON_INSTALL_DIR: path.join(local, "python") } },
  ).trim();
  const mac = target.startsWith("mac");
  if (mac) Object.assign(process.env, { APPLE_API_KEY: APPLE.apiKey, APPLE_API_KEY_ID: APPLE.apiKeyId, APPLE_API_ISSUER: APPLE.apiIssuer });
  const carried = storeMac ? buildCarriedPython(STORE_MAC_TARGETS[storeMac]) : null;
  const buildNumber = storeBuild(new Date());
  const download = storeMac ? MAS_PACKAGE(version, buildNumber) : RELEASE_FILES[target as UvTarget](version);
  // Refuses a version with no lines before anything is built (RELEASE_NOTES_MISSING).
  const releaseNotes = feedText(options.notes ?? RELEASE_NOTES, version);

  rmSync(output, { recursive: true, force: true }); // each run replaces its own folder: old and new never mix
  await build({
    publish: "never", // the site's hosting publishes a release
    targets: (mac || storeMac ? Platform.MAC : target.startsWith("linux") ? Platform.LINUX : Platform.WINDOWS)
      .createTarget(target === "win-store" ? "appx" : storeMac ? "mas" : null, target.endsWith("arm64") ? Arch.arm64 : Arch.x64),
    config: {
      appId: APP_ID,
      productName: target.startsWith("linux") ? INSTALLED_NAME : APP_NAME, // release-files.ts › INSTALLED_NAME
      copyright: "HubNX, Inc.",
      // homepage: a .deb must name one. desktopName: the name Linux desktops match the running window to
      // its launcher by (Wayland's app id), kept equal to the .desktop file's by syncDesktopName.
      extraMetadata: { version, homepage: WEBSITE_PAGES.home, desktopName: "songbrew.desktop" },
      directories: { output, buildResources: "build-resources" },
      icon: "build-resources/icon.png", // drawn by scripts/render-icons.ts from music/brand/favicon.svg
      files: ["dist/**", "package.json"],
      // LAME stays a plain file on disk, as Electron's FFmpeg does, so it can be replaced (vite.config.ts).
      asarUnpack: ["dist/renderer/lamejs/**"],
      extraResources: [
        // The engine's code only: its tests and stand-ins stay behind. ace-step.json is the pin the app checks
        // a setup against (electron/song-engine.ts › carriedCodeSha256); 0.1.15 to 0.1.19 left it out, and
        // every new setup failed at its end (the Linux check, 2026-11-11).
        { from: path.join(music, "engine"), to: "engine", filter: ["music_engine/*.py", "music_engine/blocked_words/*", "install.py", "uv-version.txt", "ace-step.json"] },
        // The store's copy carries ACE-Step's code unpacked, Python and its packages, where electron/paths.ts ›
        // carried looks; the others carry the archive and uv, which install them at setup.
        ...(storeMac
          ? [{ from: path.join(carriedFolder(STORE_MAC_TARGETS[storeMac]), "ace-step"), to: "engine/ace-step" },
            { from: path.join(carriedFolder(STORE_MAC_TARGETS[storeMac]), "python"), to: "python" },
            ...(carried!.packages.length ? [{ from: path.join(carriedFolder(STORE_MAC_TARGETS[storeMac]), "packages"), to: "python-packages" }] : [])]
          : [{ from: aceStepCode, to: `engine/${ACE_STEP_ARCHIVE}` }, { from: uv!, to: "bin", filter: ["uv", "uv.exe"] }]),
      ],
      mac: {
        // The store's copy: macOS 14 or later, as the engine asks, and no export questions at each upload.
        // electron-builder reads these from here, not from mas (review, 2026-11-13: the store build said 13.0).
        ...(storeMac ? { minimumSystemVersion: "14.0" } : {}),
        // macOS 15 asks before an app uses the local network, showing this; Send to your phone's server may set it off
        // when a phone connects (for the store copies: unverified until a Mac shows it).
        extendInfo: { NSLocalNetworkUsageDescription: LOCAL_NETWORK_USE, ...(storeMac ? { ITSAppUsesNonExemptEncryption: false } : {}) },
        target: ["dmg", "zip"], // the zip is what the Mac's updater reads
        artifactName: download.replace(/\.dmg$/, ".${ext}"),
        category: "public.app-category.music",
        identity: APPLE.identity,
        // Notarizing needs the hardened runtime; electron-builder's own entitlements let Electron run in it.
        hardenedRuntime: true,
        notarize: true,
      },
      // The store's: sandboxed (build-resources/entitlements.mas*.plist), signed with Apple Distribution and the
      // maintainer's profile, its .pkg with the installer certificate; macOS 14 or later, as the engine asks; no
      // notarizing or hardened runtime, which the store's own review takes the place of. Its carried Python is
      // signed file by file before (signCarried), so the signer, which would sign every binary-looking file, the
      // compiled Python too, leaves those folders. The Intel copy is left unsigned for check-sandbox.ts.
      mas: {
        identity: storeMac === "mas-arm64" ? APPLE.identity : null,
        ...(storeMac === "mas-arm64" ? { provisioningProfile: STORE_PROFILE } : {}),
        entitlements: "build-resources/entitlements.mas.plist",
        entitlementsInherit: "build-resources/entitlements.mas.inherit.plist",
        hardenedRuntime: false,
        notarize: false,
        type: "distribution",
        // ACE-Step's code too: it has no programs, but its pictures and compiled files look binary to the signer.
        signIgnore: ["/Contents/Resources/(python|python-packages|engine/ace-step)/"],
        artifactName: download,
      },
      ...(storeMac ? { buildVersion: buildNumber } : {}),
      ...(storeMac === "mas-arm64" ? { afterPack: (context: { appOutDir: string }) => signCarried(path.join(context.appOutDir, `${APP_NAME}.app`), carried!) } : {}),
      // Out of the updates' feed: stapled after it's written, it would be listed at its size before (review, 2026-11-04).
      dmg: { sign: true, writeUpdateInfo: false },
      win: { target: target === "win-store" ? "appx" : "nsis", executableName: INSTALLED_NAME },
      nsis: { oneClick: true, perMachine: false, artifactName: download },
      // The Store's copy updates through the Store, so it never runs the updater (electron/updates.ts ›
      // process.windowsStore); its logos are drawn by scripts/render-icons.ts into build-resources/appx.
      // privateNetworkClientServer: Send to your phone serves the home network (its listing then says so); electron-builder adds runFullTrust.
      appx: { ...MICROSOFT_STORE_IDENTITY, applicationId: STORE_APPLICATION_ID, displayName: APP_NAME, languages: ["en-US"], artifactName: download, capabilities: ["privateNetworkClientServer"] },
      // Linux (docs/features/distribution.md › Decided): an AppImage that updates itself from the site, and a
      // .deb for those who'd rather their package manager had it; for NVIDIA cards, as on Windows.
      linux: {
        target: ["AppImage", "deb"],
        category: "Audio",
        executableName: LINUX_COMMAND,
        // The launcher shows the app's name, not the Linux build's product name (release-files.ts › INSTALLED_NAME).
        desktop: { entry: { Name: APP_NAME } },
        syncDesktopName: true,
        maintainer: "Hub Nexus <music@hubnx.com>",
        synopsis: "Full songs with vocals, made on your own computer",
        description: `${APP_NAME} makes full songs with vocals from a few words, on your own computer with an NVIDIA graphics card. Free, no account.`,
      },
      appImage: { artifactName: download },
      // The AppImage project's static runtime: the AppImage opens without libfuse2, which Ubuntu 22.04 and
      // later no longer install. electron-builder still calls it a beta; the legacy runtime is its default.
      toolsets: { appimage: "1.0.3" },
      // electron-builder's own list, plus the two libraries Electron links that it leaves out: ALSA's sound
      // library, without which the app can't start (the Linux check, 2026-11-11, on a bare Ubuntu 24.04),
      // and GBM. Ubuntu 24.04's renamed packages (libgtk-3-0t64 and others) provide the old names, but two
      // provide libasound2, and apt took OSS's stand-in, which lacks what Electron calls (the same check):
      // the real one is named first, the old name kept for Ubuntu 22.04 and Debian 12.
      deb: {
        artifactName: LINUX_DEB(version),
        packageCategory: "sound",
        depends: ["libgtk-3-0", "libnotify4", "libnss3", "libxss1", "libxtst6", "xdg-utils", "libatspi2.0-0", "libuuid1",
          "libsecret-1-0", "libasound2t64 | libasound2", "libgbm1"], // gitleaks:allow: package names
      },
      // electron-updater's feed (latest-mac.yml, latest.yml, latest-linux.yml) and the app's own copy of where to read it;
      // the feed's notes are what a copy shows before it installs (electron/updates.ts).
      publish: { provider: "generic", url: options.releaseUrl ?? RELEASE_URL },
      releaseInfo: { releaseNotes },
    },
  });
  // electron-builder notarizes the app inside; the disk image people download is notarized too, and
  // Apple's ticket stapled to it, so macOS can check it even offline. (The store's needs neither.)
  if (mac) {
    const image = path.join(output, download);
    execFileSync("xcrun", ["notarytool", "submit", image, "--key", APPLE.apiKey, "--key-id", APPLE.apiKeyId, "--issuer", APPLE.apiIssuer, "--wait"], { stdio: "inherit" });
    execFileSync("xcrun", ["stapler", "staple", image], { stdio: "inherit" });
  }
  return output;
}

/** The build number Apple tells the store's uploads apart by, rising with each: the time it's made, as
 * yyyymmdd.hhmm in UTC (CFBundleVersion takes up to three numbers). */
export function storeBuild(now: Date): string {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${now.getUTCFullYear()}${two(now.getUTCMonth() + 1)}${two(now.getUTCDate())}.${two(now.getUTCHours())}${two(now.getUTCMinutes())}`;
}

/** Where a file of the carried folder goes in the app's Resources, as extraResources places them above. */
export function carriedPlace(file: string): string {
  return file.replace(/^packages\//, "python-packages/").replace(/^ace-step\//, "engine/ace-step/");
}

/** Signs every program and library the store's copy carries with Python (carried.json lists them), deepest first,
 * before the app around them is signed: programs in the app's sandbox, inherited, as Electron's helpers are;
 * libraries with no entitlements. Eight at a time. */
async function signCarried(appPath: string, carried: Carried): Promise<void> {
  const resources = path.join(appPath, "Contents", "Resources");
  const placed = carried.machO.map((file) => path.join(resources, carriedPlace(file)))
    .sort((one, other) => other.split(path.sep).length - one.split(path.sep).length);
  const run = promisify(execFile);
  const inherit = path.join(appFolder, "build-resources", "entitlements.mas.inherit.plist");
  for (let start = 0; start < placed.length; start += 8) {
    await Promise.all(placed.slice(start, start + 8).map(async (file) => {
      const program = (await run("file", ["-b", file])).stdout.includes("executable");
      await run("codesign", ["--force", "--sign", STORE_SIGNER, ...(program ? ["--entitlements", inherit] : []), file]);
    }));
  }
  console.log(`signed the ${placed.length} programs and libraries the store's copy carries with Python`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const target = process.argv[2] as PackageTarget;
  const targets = [...Object.keys(UV_TARGETS), ...Object.keys(STORE_MAC_TARGETS)];
  if (!targets.includes(target)) throw new Error(`pnpm package ${targets.join(" | ")}`);
  console.log(`Packaged: ${await packageApp(target)}`);
}
