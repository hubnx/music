/**
 * The Mac App Store's copy in Apple's sandbox, on this Intel Mac (docs/features/distribution.md › The store copies:
 * no Apple-chip Mac, and no paid one, so Apple's review and the store's first users are the first on one). The
 * Intel copy (`pnpm package mas-x64`, unsigned, carrying Python and ACE-Step's code but no packages: PyTorch has no
 * Intel Mac build) is copied, given an identifier of its own (`com.hubnx.music.check`, so its container is never a
 * real copy's), signed for this Mac alone as the store's build is signed (its Python's programs and Electron's
 * helpers in the app's sandbox, inherited), with the store's entitlements plus a listening port for this script,
 * and opened. Then, inside the sandbox:
 *   - it is the store's copy (process.mas), its data in its container, and setup says the store's download;
 *   - the app writes into Music › Songbrew, where songs go, and its carried Python, started from the app, writes
 *     there too, as the engine writes each take, but not onto the Desktop, outside what the sandbox allows;
 *   - the carried Python loads the native parts of its own library (ssl, sqlite3, ctypes) from the sealed app;
 *   - Set up runs install.py with the carried Python, which refuses an Intel Mac cleanly, as setup would here;
 *   - Settings › About says the App Store updates it, with no check of its own.
 * Its result, the app's logs and pictures go in music/local/sandbox-check/ (each run's log kept in logs/). macOS
 * keeps the container: `rm -rf ~/Library/Containers/com.hubnx.music.check` removes it.
 *
 *   pnpm build && pnpm package mas-x64 && pnpm exec node scripts/check-sandbox.ts
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmdirSync } from "node:fs";
import { appendFile, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { _electron as electron } from "playwright-core";
import { APP_ID, APP_NAME, DATA_FOLDER_NAME, DOWNLOAD_GIGABYTES } from "../src/shared/app-api.ts";
import { carriedFolder, type Carried } from "./carried-python.ts";
import { carriedPlace } from "./package.ts";
import { appFolder, electronEnvironment, OUR_APPS, watchFrontmost } from "./start.ts";
// Behind whatever the developer is doing: fails loudly if the app in front changed (start.ts › watchFrontmost).
const stillBehind = watchFrontmost();

const IDENTIFIER = `${APP_ID}.check`; // one of start.ts › OUR_APPS, so the watch sees it
const TEAM = "HK389YH5KK";
const local = path.resolve(appFolder, "..", "local");
const built = path.join(local, "release", "mas-x64", "mas", `${APP_NAME}.app`);
const folder = path.join(local, "sandbox-check");
const app = path.join(folder, "copy", `${APP_NAME}.app`);
const log = path.join(folder, "logs", `${new Date().toISOString().replace(/[:.]/g, "-")}.log`);
const container = path.join(process.env.HOME!, "Library", "Containers", IDENTIFIER, "Data");
const inherit = path.join(appFolder, "build-resources", "entitlements.mas.inherit.plist");
// Where a store copy's songs go; the check takes away the folder if it made it and left it empty.
const songsFolder = path.join(process.env.HOME!, "Music", APP_NAME);
const songsFolderWasThere = existsSync(songsFolder);

async function report(line: string): Promise<void> {
  console.log(line);
  await appendFile(log, `${line}\n`);
}

async function check(passed: boolean, line: string): Promise<void> {
  if (!passed) throw new Error(`SANDBOX_CHECK_FAILED: ${line}`);
  await report(`ok: ${line}`);
}

const plist = (file: string, key: string, value: string) => execFileSync("plutil", ["-replace", key, "-string", value, file]);
const sign = (file: string, entitlements?: string) =>
  execFileSync("codesign", ["--force", "--sign", "-", ...(entitlements ? ["--entitlements", entitlements] : []), file], { stdio: "pipe" });

if (!existsSync(built)) throw new Error(`no Intel store copy at ${built}: pnpm build && pnpm package mas-x64`);
for (const entry of await readdir(folder).catch(() => [])) if (entry !== "logs") await rm(path.join(folder, entry), { recursive: true, force: true });
await mkdir(path.dirname(log), { recursive: true });
await mkdir(path.dirname(app), { recursive: true });
execFileSync("ditto", [built, app]);

// Its own identifier, the helpers' after it, and the team Electron's store build names its app group by.
plist(path.join(app, "Contents", "Info.plist"), "CFBundleIdentifier", IDENTIFIER);
plist(path.join(app, "Contents", "Info.plist"), "ElectronTeamID", TEAM);
// The screen watch knows the copy only by these ids (start.ts › OUR_APPS): one it can't name would pass blind.
const given = execFileSync("plutil", ["-extract", "CFBundleIdentifier", "raw", path.join(app, "Contents", "Info.plist")], { encoding: "utf8" }).trim();
if (!OUR_APPS.includes(given)) throw new Error(`UNWATCHED_COPY: ${given} isn't one of ${OUR_APPS.join(", ")} (start.ts)`);
const frameworks = path.join(app, "Contents", "Frameworks");
const helpers = (await readdir(frameworks)).filter((name) => name.endsWith(".app")).map((name) => path.join(frameworks, name));
// Electron's store build also carries a login item's helper, launched by macOS rather than by the app.
const loginItems = path.join(app, "Contents", "Library", "LoginItems");
const loginHelpers = existsSync(loginItems) ? (await readdir(loginItems)).filter((name) => name.endsWith(".app")).map((name) => path.join(loginItems, name)) : [];
for (const helper of [...helpers, ...loginHelpers]) {
  const info = path.join(helper, "Contents", "Info.plist");
  plist(info, "CFBundleIdentifier", execFileSync("plutil", ["-extract", "CFBundleIdentifier", "raw", info], { encoding: "utf8" }).trim().replace(APP_ID, IDENTIFIER));
}

// Signed as the store's build is (package.ts › signCarried, then electron-builder), deepest first, for this Mac alone.
const carried = JSON.parse(readFileSync(path.join(carriedFolder("x64"), "carried.json"), "utf8")) as Carried;
const resources = path.join(app, "Contents", "Resources");
for (const file of carried.machO.map((each) => path.join(resources, carriedPlace(each)))) {
  sign(file, execFileSync("file", ["-b", file], { encoding: "utf8" }).includes("executable") ? inherit : undefined);
}
for (const file of execFileSync("find", [path.join(frameworks, "Electron Framework.framework"), "-type", "f", "-perm", "+111"], { encoding: "utf8" }).trim().split("\n")) {
  if (execFileSync("file", ["-b", file], { encoding: "utf8" }).startsWith("Mach-O")) sign(file);
}
sign(path.join(frameworks, "Electron Framework.framework"));
// electron-builder gives the login item's helper the helpers' entitlements too.
for (const helper of [...helpers, ...loginHelpers]) sign(helper, inherit);
const store = execFileSync("plutil", ["-convert", "json", "-o", "-", path.join(appFolder, "build-resources", "entitlements.mas.plist")], { encoding: "utf8" });
const entitlements = { ...JSON.parse(store) as Record<string, unknown>,
  "com.apple.security.application-groups": [`${TEAM}.${IDENTIFIER}`],
  "com.apple.security.network.server": true }; // this script's way in: the window's and the main process's debugging ports
const checkEntitlements = path.join(folder, "entitlements.check.plist");
await writeFile(checkEntitlements, JSON.stringify(entitlements));
execFileSync("plutil", ["-convert", "xml1", checkEntitlements]);
sign(app, checkEntitlements);
await check(execFileSync("codesign", ["-d", "--entitlements", "-", "--xml", app], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).includes("com.apple.security.app-sandbox"),
  "the copy is signed with the sandbox");

const running = await electron.launch({ executablePath: path.join(app, "Contents", "MacOS", APP_NAME), env: electronEnvironment() as Record<string, string> });
try {
  const page = await running.firstWindow();
  const inside = await running.evaluate(({ app: electronApp }) => ({ mas: process.mas === true, data: electronApp.getPath("userData") }));
  await check(inside.mas && inside.data.startsWith(container), `it's the store's copy, its data in its container (${inside.data})`);
  await page.getByRole("button", { name: "Set up" }).waitFor({ timeout: 60_000 });
  const setup = await page.locator("#screen").innerText();
  await check(setup.includes(`${DOWNLOAD_GIGABYTES.macAppStore} GB`), `setup says the store's download, ${DOWNLOAD_GIGABYTES.macAppStore} GB: its packages come with it`);

  // Where songs go: the folder Settings shows and Show in Finder opens is the person's own Music › APP_NAME, never the
  // container's link to it (App Review rejected 0.1.36 for user files "in the container", 2.4.5(i), 2026-12-02).
  const shown = await page.evaluate(() => (window as unknown as { music: { songsFolder(): Promise<string> } }).music.songsFolder());
  await check(shown === songsFolder, `the songs folder the app shows is the person's own, ${songsFolder} (it says ${shown})`);
  // Written there, by the app and by its carried Python, as the engine writes each take; not outside.
  const python = path.join(resources, "python", "bin", "python3.12");
  const written = await running.evaluate(async (_electron, { program, songs }) => {
    // The app's own require: code sent here can't import.
    const load = process.mainModule!.require.bind(process.mainModule);
    const { mkdir, readFile, rm, writeFile } = load("node:fs/promises") as typeof import("node:fs/promises");
    const { execFileSync } = load("node:child_process") as typeof import("node:child_process");
    const { join } = load("node:path") as typeof import("node:path");
    await mkdir(songs, { recursive: true });
    await writeFile(join(songs, ".sandbox-check"), "app");
    const byApp = await readFile(join(songs, ".sandbox-check"), "utf8");
    await rm(join(songs, ".sandbox-check"));
    const probe = "import pathlib, sys, ssl, sqlite3, ctypes\n" +
      "p = pathlib.Path(sys.argv[1]) / '.sandbox-check'; p.write_text('python'); said = p.read_text(); p.unlink()\n" +
      "try:\n    pathlib.Path(sys.argv[2]).write_text('x'); outside = 'written'\nexcept PermissionError:\n    outside = 'refused'\n" +
      "print(said, outside, sys.version.split()[0])";
    const desktop = join(process.env.HOME!.replace(/\/Library\/Containers\/.*$/, ""), "Desktop", ".songbrew-sandbox-check");
    const byPython = execFileSync(program, ["-c", probe, songs, desktop], { encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } }).trim();
    return { songs, byApp, byPython };
  }, { program: python, songs: shown });
  await check(written.byApp === "app", `the app writes into Music › ${APP_NAME} at its real path (${written.songs})`);
  const [byPython, outside, version] = written.byPython.split(" ");
  await check(byPython === "python", `its carried Python ${version} starts in the sandbox, loads ssl, sqlite3 and ctypes, and writes there too`);
  await check(outside === "refused", "but the sandbox keeps it off the Desktop");

  // install.py's refusal comes back as its event (its log holds only what it writes to stderr): the screen's
  // wording and its link to the computers that work are that error's alone (src/words.ts › unsupported_computer).
  await page.getByRole("button", { name: "Set up" }).click();
  await page.getByRole("heading", { name: "Setup didn't finish" }).waitFor({ timeout: 60_000 });
  const refused = await page.locator("#screen").innerText();
  await page.screenshot({ path: path.join(folder, "setup-refused.png") });
  await check(refused.includes("needs an Apple chip") && refused.includes("See which computers work"),
    "Set up runs install.py with the carried Python, which refuses an Intel Mac cleanly");

  await page.getByRole("button", { name: "Settings" }).click();
  const about = page.locator(".update-row");
  await about.waitFor();
  await check((await about.innerText()).includes("Updates come from the App Store.") && !(await about.getByRole("button").count()),
    "Settings › About says the App Store updates it, with no check of its own");
  await page.screenshot({ path: path.join(folder, "settings.png") });
  await report("sandbox check passed");
} catch (error) {
  const logs = path.join(container, "Library", "Application Support", DATA_FOLDER_NAME, "logs");
  const said = existsSync(logs) ? (await readdir(logs)).map((name) => `--- ${name}:\n${readFileSync(path.join(logs, name), "utf8").slice(-3000)}`).join("\n") : "(no logs)";
  await report(`FAILED: ${String(error)}\n${said}`);
  throw error;
} finally {
  await running.close().catch(() => undefined);
  await rm(path.join(folder, "copy"), { recursive: true, force: true });
  if (!songsFolderWasThere && existsSync(songsFolder) && !readdirSync(songsFolder).length) rmdirSync(songsFolder);
}

const moved = stillBehind();
if (moved) throw new Error(moved);
