/**
 * Checks that an installed copy updates itself (electron/updates.ts), the whole way, on this Mac. It
 * packages an older and a newer Intel copy, signed and notarized as a release is, both looking for
 * updates on a server here; installs the older from its disk image and opens it, as a person does;
 * waits for the notice that the newer one is ready; opens its What's new, which must show the newer's
 * line from the feed; presses Restart to update; and checks that the newer
 * copy opens in its place, still the person's own, signed and accepted by macOS. Into
 * music/local/update-check, whose packages each run replaces; its screenshot of the notice too, and its
 * result in logs/, which stay. About half an hour, most of it Apple's notary.
 *
 *   pnpm build && pnpm exec node scripts/check-update.ts
 *
 * Packaged, the app keeps its data, and the updater its downloads, in this Mac's own folders: this
 * clears them before and after (scripts/app-folders.ts).
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { appendFile, mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { APP_NAME } from "../src/shared/app-api.ts";
import { clearAppTraces } from "./app-folders.ts";
import { packageApp } from "./package.ts";
import { RELEASE_FILES } from "./release-files.ts";
import { appFolder, electronEnvironment, watchFrontmost } from "./start.ts";
// Behind whatever the developer is doing: fails loudly if the app in front changed (start.ts › watchFrontmost).
const stillBehind = watchFrontmost();
import { appWindow, CHECK_NOTES, pressRestart, readyNotice, serveFolder, waitFor, whatsNewBeforeInstall } from "./update-checks.ts";

const OLDER = "0.0.1"; // below every real version, so neither copy can pass for a release
const NEWER = "0.0.2";
// In this app's block of ports: the feed's server, and the window's DevTools.
const PORT = 4112;
const WINDOW_PORT = 4113;
const releaseUrl = `http://127.0.0.1:${PORT}/`;
const folder = path.resolve(appFolder, "..", "local", "update-check");
const installed = path.join(folder, "installed", `${APP_NAME}.app`);
const program = path.join(installed, "Contents", "MacOS", APP_NAME);
const appOutput = path.join(folder, "app-output.txt");
// Each run's result is kept (the keep rule: a release rests on it); its packages, 600 MB, are not.
const log = path.join(folder, "logs", `${new Date().toISOString().replace(/[:.]/g, "-")}.log`);

async function report(line: string): Promise<void> {
  console.log(line);
  await appendFile(log, `${line}\n`);
}

/** While Squirrel swaps the bundle, its Info.plist is briefly missing: no version yet. */
function installedVersion(): string {
  try {
    return execFileSync("plutil", ["-extract", "CFBundleShortVersionString", "raw", path.join(installed, "Contents", "Info.plist")], { encoding: "utf8" }).trim();
  } catch {
    return "";
  }
}

/** The installed copy's running main process, if any (pgrep finds none: exit 1). */
function openCopy(): number | null {
  try {
    return Number(execFileSync("pgrep", ["-f", program], { encoding: "utf8" }).split("\n")[0]);
  } catch {
    return null;
  }
}

for (const entry of await readdir(folder).catch(() => [])) {
  if (entry !== "logs") await rm(path.join(folder, entry), { recursive: true, force: true });
}
await mkdir(path.dirname(log), { recursive: true });
const older = await packageApp("mac-x64", { version: OLDER, releaseUrl, output: path.join(folder, "older"), notes: CHECK_NOTES });
const newer = await packageApp("mac-x64", { version: NEWER, releaseUrl, output: path.join(folder, "newer"), notes: CHECK_NOTES });

// Installed as a person does: the app copied out of its disk image.
const mount = path.join(folder, "disk-image");
await mkdir(path.dirname(installed), { recursive: true });
execFileSync("hdiutil", ["attach", path.join(older, RELEASE_FILES["mac-x64"](OLDER)), "-nobrowse", "-readonly", "-mountpoint", mount]);
try {
  execFileSync("ditto", [path.join(mount, `${APP_NAME}.app`), installed]);
} finally {
  execFileSync("hdiutil", ["detach", mount]);
}

// The newer copy's feed and files, served as the website serves them.
const server = await serveFolder(newer, PORT);

await clearAppTraces();
const started = Date.now();
const seconds = () => Math.round((Date.now() - started) / 1000);
try {
  // Opened by macOS, in the background, as a person opens it. Started by this script instead, the app
  // counted as part of the terminal, which macOS doesn't let change apps, so Squirrel asked for an
  // administrator's password and installed as root (the first run, 2026-11-04). `open` passes this
  // script's environment on, VS Code's ELECTRON_RUN_AS_NODE too, unless it's taken out (start.ts).
  execFileSync("open", ["-n", "-g", "-j", "--stdout", appOutput, "--stderr", appOutput, installed, "--args", `--remote-debugging-port=${WINDOW_PORT}`],
    { env: electronEnvironment() });
  await waitFor("the older copy open", 60, () => openCopy() !== null);
  const olderCopy = openCopy();
  const page = await appWindow(WINDOW_PORT);
  const notice = await readyNotice(page, NEWER);
  await report(`the notice, after ${seconds()} s: ${notice}`);
  await page.screenshot({ path: path.join(folder, "notice.png") });
  const whatsNew = await whatsNewBeforeInstall(page, CHECK_NOTES.find((note) => note.version === NEWER)!, CHECK_NOTES.find((note) => note.version === OLDER)!, path.join(folder, "whats-new.png"));
  await report(`What's new, before it installs: ${whatsNew}`);
  await pressRestart(page);
  await waitFor("the older copy to quit", 60, () => openCopy() !== olderCopy);
  // Squirrel puts the newer copy in place once the app has quit, then opens it.
  await waitFor(`version ${NEWER} in place`, 180, () => installedVersion() === NEWER);
  await waitFor("the newer copy open", 60, () => ![null, olderCopy].includes(openCopy()));
  if (statSync(installed).uid !== process.getuid?.()) throw new Error("UPDATE_INSTALLED_AS_ROOT: Squirrel needed an administrator's password");
  execFileSync("codesign", ["--verify", "--deep", "--strict", installed]);
  execFileSync("spctl", ["--assess", "--type", "execute", installed]);
  await report(`updated ${OLDER} → ${NEWER} in ${seconds()} s: the newer copy is open, still this user's, signed, and accepted by macOS`);
} catch (error) {
  const output = existsSync(appOutput) ? readFileSync(appOutput, "utf8").trim() : "";
  await report(`FAILED: ${String(error)}\n--- the app's output:\n${output || "(none)"}`);
  throw error;
} finally {
  await report(`served: ${server.served.join(", ") || "nothing"}`);
  try {
    execFileSync("pkill", ["-f", program]);
  } catch {
    // none open
  }
  server.close();
  await waitFor("the app to close", 30, () => openCopy() === null).catch((error: unknown) => report(String(error)));
  await clearAppTraces();
}

const moved = stillBehind();
if (moved) throw new Error(moved);
