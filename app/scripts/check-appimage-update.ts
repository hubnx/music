/**
 * Checks that an AppImage updates itself (electron/updates.ts), the whole way, on Linux, as
 * check-update.ts does on a Mac: an older and a newer AppImage are packaged here, both looking for
 * updates on a server here, which serves the newer. Twice, from a fresh copy of the older, kept under
 * its release name and opened as a desktop opens it, which must say the newer one is ready:
 *   restart  Restart to update: the newer must take the older's place and open. Packaged here, the older's What's
 *            new must first show the newer's line, from the feed.
 *   quit     the window closed instead: the newer must take its place without opening (electron-updater
 *            installs on quit, telling the new AppImage to exit once it's in).
 * With --from-site <a released AppImage>, that release updates to the website's newest instead, as a
 * person's copy does (it only reads the website). GitHub's Ubuntu runs it on a virtual screen
 * (.github/workflows/linux-update.yml); its result goes in music/local/update-check/logs/.
 *
 *   pnpm build && node scripts/check-appimage-update.ts [--from-site <Songbrew-<version>-x86_64.AppImage>]
 */
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, openSync, readdirSync, readFileSync, statSync } from "node:fs";
import { appendFile, chmod, copyFile, mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { clearAppTraces } from "./app-folders.ts";
import { packageApp } from "./package.ts";
import { RELEASE_FILES, RELEASE_URL, UPDATE_FILES } from "./release-files.ts";
import { appFolder, electronEnvironment } from "./start.ts";
import { appWindow, CHECK_NOTES, pressRestart, readyNotice, serveFolder, waitFor, whatsNewBeforeInstall } from "./update-checks.ts";

const { values } = parseArgs({ options: { "from-site": { type: "string" } } });
const OLDER = "0.0.1"; // as check-update.ts: below every real version, so neither copy can pass for a release
const NEWER = "0.0.2";
const PORT = 4112; // in this app's block of ports, as check-update.ts
const WINDOW_PORT = 4113;
const FEED = UPDATE_FILES["linux-x64"](NEWER).feed;
const folder = path.resolve(appFolder, "..", "local", "update-check");
const log = path.join(folder, "logs", `linux-${new Date().toISOString().replace(/[:.]/g, "-")}.log`);

async function report(line: string): Promise<void> {
  console.log(line);
  await appendFile(log, `${line}\n`);
}

/** The feed's newest version and its AppImage, as electron-builder writes them at the feed's top level. */
function newestIn(feed: string): { version: string; file: string; sha512: string } {
  const value = (key: string) => feed.match(new RegExp(`^${key}: '?([^'\\n]+)'?$`, "m"))?.[1];
  const [version, file, sha512] = [value("version"), value("path"), value("sha512")];
  if (!version || !file || !sha512 || file !== RELEASE_FILES["linux-x64"](version)) throw new Error(`UPDATE_FEED_UNREADABLE:\n${feed}`);
  return { version, file, sha512 };
}

function alive(pid: number): boolean {
  try {
    return !readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1]!.startsWith("Z"); // a zombie has quit
  } catch {
    return false;
  }
}

/** The apps open from AppImages, each with the version it says it is: an AppImage's runtime mounts the file's
 * contents and runs the app from there, its desktop entry naming the version (X-AppImage-Version). The app
 * itself can't be asked: Chromium keeps its environment from other processes. */
function appsOpen(): { pid: number; version: string | null }[] {
  let programs: string[];
  try {
    programs = execFileSync("pgrep", ["-f", "^/tmp/\\.mount_[^ ]+/songbrew( |$)"], { encoding: "utf8" }).trim().split("\n");
  } catch {
    return []; // pgrep finds none: exit 1
  }
  return programs.flatMap((pid) => {
    try {
      const args = readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0");
      if (args.some((arg) => arg.startsWith("--type="))) return []; // Chromium's helpers, not the app
      const mount = path.dirname(args[0]!);
      const entry = readdirSync(mount).find((name) => name.endsWith(".desktop"));
      const version = entry ? readFileSync(path.join(mount, entry), "utf8").match(/^X-AppImage-Version=(.+)$/m)?.[1] ?? null : null;
      return [{ pid: Number(pid), version }];
    } catch {
      return []; // gone while being looked at
    }
  });
}

/** Every process of the check's copies, for a failure's report. */
function processes(): string {
  try {
    return execFileSync("sh", ["-c", "ps -eo pid,ppid,etimes,args | grep -E 'mount_|update-check/copies' | grep -v grep"], { encoding: "utf8" }).trim();
  } catch {
    return "(none)";
  }
}

for (const entry of await readdir(folder).catch(() => [])) {
  if (entry !== "logs") await rm(path.join(folder, entry), { recursive: true, force: true });
}
await mkdir(path.dirname(log), { recursive: true });
const fromSite = values["from-site"];
let older: string;
let newest: ReturnType<typeof newestIn>;
let server: Awaited<ReturnType<typeof serveFolder>> | null = null;
if (fromSite) {
  older = path.resolve(fromSite);
  newest = newestIn(await (await fetch(new URL(FEED, RELEASE_URL))).text());
} else {
  const releaseUrl = `http://127.0.0.1:${PORT}/`;
  const olderFolder = await packageApp("linux-x64", { version: OLDER, releaseUrl, output: path.join(folder, "older"), notes: CHECK_NOTES });
  const newerFolder = await packageApp("linux-x64", { version: NEWER, releaseUrl, output: path.join(folder, "newer"), notes: CHECK_NOTES });
  older = path.join(olderFolder, RELEASE_FILES["linux-x64"](OLDER));
  newest = newestIn(readFileSync(path.join(newerFolder, FEED), "utf8"));
  server = await serveFolder(newerFolder, PORT);
}
const olderVersion = path.basename(older).match(/\d+\.\d+\.\d+/)?.[0];
if (!olderVersion || olderVersion === newest.version) throw new Error(`${older} isn't older than ${newest.version}`);

/** A fresh copy of the older AppImage, under its release name in a folder of its own, opened with its window's
 * DevTools port; a person marks the file executable before opening it. */
async function openOlder(run: string) {
  await clearAppTraces();
  const kept = path.join(folder, "copies", run);
  await mkdir(kept, { recursive: true });
  const image = path.join(kept, path.basename(older));
  await copyFile(older, image);
  await chmod(image, 0o755);
  const output = openSync(path.join(folder, `app-output-${run}.txt`), "a");
  // The runtime becomes the app in the end (exec), so the process started is the app's own.
  const opened = spawn(image, [`--remote-debugging-port=${WINDOW_PORT}`], { detached: true, stdio: ["ignore", output, output], env: electronEnvironment() });
  opened.unref();
  const page = await appWindow(WINDOW_PORT);
  const notice = await readyNotice(page, newest.version);
  await report(`${run}: the notice: ${notice}`);
  return { image, page, pid: opened.pid! };
}

/** Once the older copy has quit: the newer AppImage in its folder, under the newer release's name (a file
 * named without a version keeps its name), whole, executable, and the older gone. */
async function newerInPlace(image: string, pid: number): Promise<string> {
  await waitFor("the older copy to quit", 60, () => !alive(pid));
  const placed = /\d+\.\d+\.\d+/.test(path.basename(image)) ? path.join(path.dirname(image), newest.file) : image;
  await waitFor(`${newest.file} in place`, 60, () => existsSync(placed));
  if (placed !== image && existsSync(image)) throw new Error(`UPDATE_LEFT_OLDER: ${image} is still there`);
  const sha512 = createHash("sha512").update(readFileSync(placed)).digest("base64");
  if (sha512 !== newest.sha512) throw new Error(`UPDATE_FILE_WRONG: ${placed} isn't the feed's ${newest.file}`);
  if ((statSync(placed).mode & 0o111) === 0) throw new Error(`UPDATE_NOT_EXECUTABLE: ${placed}`);
  return placed;
}

/** Closes every copy, and waits until all their processes have gone: a copy started by another holds what that
 * one had open (its window's debugging port too), until it ends. */
async function stopAll(): Promise<void> {
  for (const pattern of ["/tmp/\\.mount_", "update-check/copies/"]) { // the apps, then what serves their files
    try {
      execFileSync("pkill", ["-f", pattern]);
    } catch {
      // none open
    }
  }
  await waitFor("the copies to close", 30, () => processes() === "(none)");
}

const started = Date.now();
const seconds = () => Math.round((Date.now() - started) / 1000);
try {
  await report(`${fromSite ? "from the website" : "packaged here"}: ${olderVersion} → ${newest.version}`);

  const restart = await openOlder("restart");
  await restart.page.screenshot({ path: path.join(folder, "notice-linux.png") });
  // A release from the website may predate What's new (0.1.32), and its notes are the release's own.
  if (!fromSite) {
    const whatsNew = await whatsNewBeforeInstall(restart.page, CHECK_NOTES.find((note) => note.version === NEWER)!, CHECK_NOTES.find((note) => note.version === OLDER)!, path.join(folder, "whats-new-linux.png"));
    await report(`restart: What's new, before it installs: ${whatsNew}`);
  }
  await pressRestart(restart.page);
  const restarted = await newerInPlace(restart.image, restart.pid);
  // Started by the older copy as it quits; it must still be open once the older has gone.
  const newerOpen = () => appsOpen().some((app) => app.version === newest.version);
  await waitFor(`${newest.version} open`, 60, newerOpen);
  await sleep(10_000);
  if (!newerOpen()) throw new Error(`UPDATE_CLOSED_AFTER_RESTART: ${newest.version} opened, then quit`);
  await report(`restart: updated in ${seconds()} s: ${path.basename(restarted)} in the older's place, whole, and ${newest.version} open`);
  await stopAll();

  const quit = await openOlder("quit");
  // A person closes the window; the app quits with it (electron/main.ts › window-all-closed).
  await quit.page.evaluate(() => window.close()).catch((error: unknown) => {
    if (!/closed/i.test(String(error))) throw error;
  });
  const placed = await newerInPlace(quit.image, quit.pid);
  await sleep(10_000);
  const opened = appsOpen();
  if (opened.length) throw new Error(`UPDATE_OPENED_ON_QUIT: ${opened.map((app) => app.version).join(", ")} opened after the window was closed`);
  await report(`quit: updated in ${seconds()} s: ${path.basename(placed)} in the older's place, whole, and not opened`);
} catch (error) {
  const outputs = (await readdir(folder)).filter((name) => name.startsWith("app-output-"));
  const said = outputs.map((name) => `--- ${name}:\n${readFileSync(path.join(folder, name), "utf8").trim() || "(nothing)"}`);
  await report(`FAILED: ${String(error)}\n--- the copies' processes:\n${processes()}\n${said.join("\n")}`);
  throw error;
} finally {
  if (server) await report(`served: ${server.served.join(", ") || "nothing"}`);
  server?.close();
  await stopAll().catch((error: unknown) => report(String(error)));
  await clearAppTraces();
}
