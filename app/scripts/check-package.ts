/**
 * Opens the packaged app and checks it works from what it carries: first that it carries the ACE-Step
 * code tested (engine/ace-step.json), which an Intel Mac's setup never reaches. Then it presses Set up;
 * on a computer that can make songs, waits for setup (about 10 GB on a Mac, 14 GB on Windows or Linux)
 * and makes a song, and on one that can't (an Intel Mac, a PC without an NVIDIA card, as GitHub's
 * machines), checks that the app says so. A screenshot lands in music/local/screens/package-<name>.png.
 *
 *   pnpm exec node scripts/check-package.ts mac-x64             the build in music/local/release
 *   node scripts/check-package.ts --program <the app's program>  an installed app (the Linux check,
 *                                                               engine/check_linux_app.py, with
 *                                                               /opt/hubnx-music/songbrew from the .deb)
 *   node scripts/check-package.ts --program <the .AppImage>     that it opens to its first screen: what
 *                                                               it carries is the .deb's, checked there
 *
 * The app keeps its data in the system's folder for it, which this clears first (scripts/app-folders.ts),
 * and keeps what a successful setup downloaded.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { _electron as electron, type Page } from "playwright-core";
import { LAME_FILE } from "../src/audio-files.ts";
import { ACE_STEP_ARCHIVE, APP_NAME } from "../src/shared/app-api.ts";
import { INSTALLED_NAME } from "./release-files.ts";
import { appData, clearAppTraces } from "./app-folders.ts";
import { appFolder, electronEnvironment, OUR_APPS, watchFrontmost } from "./start.ts";
// Behind whatever the developer is doing: fails loudly if the app in front changed (start.ts › watchFrontmost).
const stillBehind = watchFrontmost();

const { values, positionals } = parseArgs({ allowPositionals: true, options: { program: { type: "string" } } });
const target = positionals[0] ?? "mac-x64";
const music = path.resolve(appFolder, "..");
const program = values.program ?? (target.startsWith("mac")
  ? path.join(music, "local", "release", target, target.endsWith("arm64") ? "mac-arm64" : "mac", `${APP_NAME}.app`, "Contents", "MacOS", APP_NAME)
  : path.join(music, "local", "release", target, "win-unpacked", `${INSTALLED_NAME}.exe`));
// An AppImage keeps its files inside itself, mounted only while it runs.
const appImage = program.endsWith(".AppImage");
const name = appImage ? "appimage" : values.program ? "installed" : target;
// A Mac copy's id must be one the screen watch knows (start.ts › OUR_APPS), or a check that took the screen would pass
// blind (hubnx Agent's, 2026-11-20).
if (program.includes(".app/Contents/MacOS/")) {
  const identifier = execFileSync("plutil", ["-extract", "CFBundleIdentifier", "raw", path.join(program, "..", "..", "Info.plist")], { encoding: "utf8" }).trim();
  if (!OUR_APPS.includes(identifier)) throw new Error(`UNWATCHED_COPY: ${identifier} isn't one of ${OUR_APPS.join(", ")} (start.ts)`);
  console.log(`its id, ${identifier}, is one the screen watch knows`);
}
// Chromium refuses to run as root with its sandbox on: the Linux check's machine runs everything as root.
const launchArguments = process.platform === "linux" && process.getuid?.() === 0 ? ["--no-sandbox"] : [];

/** What install.py asks of a computer first: an Apple chip, or an NVIDIA card that nvidia-smi names. */
function canMakeSongs(): boolean {
  if (process.platform === "darwin") return process.arch === "arm64";
  try {
    return execFileSync("nvidia-smi", ["-L"], { encoding: "utf8", timeout: 30_000 }).includes("GPU");
  } catch {
    return false;
  }
}
const SETUP_MINUTES = 60; // a 12 GB download at most, then loading the models
const SONG_MINUTES = 15;
const HEARING_MINUTES = 3; // the recognizer hears a take once its lyric times are filed

function firstLines(text: string): string {
  return text.split("\n").filter((line) => line.trim()).slice(0, 3).join(" | ");
}

async function makeSong(page: Page): Promise<void> {
  const studio = page.getByRole("heading", { name: "Make a song" });
  const setupFailed = page.locator(".setup h1").filter({ hasText: /didn't finish/ });
  await studio.or(setupFailed).waitFor({ timeout: SETUP_MINUTES * 60_000 });
  if (await setupFailed.isVisible()) throw new Error(`setup failed: ${firstLines(await page.locator(".setup").innerText())}`);
  console.log(`set up: ${firstLines(await page.locator(".studio").innerText())}`);
  // The button says "Getting ready…" while the models load, a minute or two at each open; loading can fail.
  await page.getByRole("button", { name: "Make song" }).or(setupFailed).waitFor({ timeout: 10 * 60_000 });
  if (await setupFailed.isVisible()) throw new Error(`the models didn't load: ${firstLines(await page.locator(".setup").innerText())}`);
  await page.getByLabel("Describe your song").fill("an upbeat pop song about a summer road trip");
  const started = Date.now();
  await page.getByRole("button", { name: "Make song" }).click();
  const done = page.getByRole("button", { name: "Make another take" });
  const songFailed = page.locator(".form-message").filter({ hasText: /\S/ });
  await done.or(songFailed).waitFor({ timeout: SONG_MINUTES * 60_000 });
  if (await songFailed.isVisible()) throw new Error(`the song failed: ${await songFailed.innerText()}`);
  console.log(`a song in ${Math.round((Date.now() - started) / 1000)} s: ${firstLines(await page.locator(".song").innerText())}`);
}

/** The take heard by the recognizer, or its hearing found unreliable (engine.log says so): the check stopped at
 * the song until 0.1.30, and the recognizer failed on every NVIDIA take from 0.1.14 to 0.1.29 unseen. */
async function waitForHearing(songsFolder: string): Promise<void> {
  const engineLog = path.join(appData, "logs", "engine.log");
  for (const until = Date.now() + HEARING_MINUTES * 60_000; Date.now() < until; await new Promise((resolve) => setTimeout(resolve, 2000))) {
    const records = (await readdir(songsFolder)).filter((name) => name.endsWith(".json") && !name.startsWith("."));
    const heard = await Promise.all(records.map(async (name) => (JSON.parse(await readFile(path.join(songsFolder, name), "utf8")) as { heard: unknown }).heard));
    if (heard.some((lines) => lines !== null)) {
      console.log("the take was heard: its lines are checked");
      return;
    }
    const log = await readFile(engineLog, "utf8").catch(() => "");
    if (log.includes("hearing_failed")) throw new Error(`HEARING_FAILED: ${log.split("\n").find((line) => line.includes("hearing_failed"))}`);
    if (log.includes("hearing_unreliable")) {
      console.log("the take was heard, unreliably: its lines stay unmarked, as designed (hearing.py › UNHEARD_AT_MOST)");
      return;
    }
  }
  throw new Error(`HEARING_NEVER_CAME: no take heard within ${HEARING_MINUTES} minutes`);
}

// What went wrong is in the app's logs, which a check on another machine (Linux's, on Modal) can't open: they go in its output.
async function printLogs(): Promise<void> {
  for (const log of ["install.log", "engine.log"]) {
    const text = await readFile(path.join(appData, "logs", log), "utf8").catch(() => "(none)");
    console.log(`--- ${log}, the end:\n${text.split("\n").slice(-40).join("\n")}`);
  }
}

async function checkCarriedFiles(): Promise<void> {
  // install.py checks the computer before it opens the archive, so this is the only check of it here.
  const resources = process.platform === "darwin" ? path.join(path.dirname(program), "..", "Resources") : path.join(path.dirname(program), "resources");
  const pin = JSON.parse(await readFile(path.join(music, "engine", "ace-step.json"), "utf8")) as { sha256: string };
  const carried = createHash("sha256").update(await readFile(path.join(resources, "engine", ACE_STEP_ARCHIVE))).digest("hex");
  if (carried !== pin.sha256) throw new Error(`ACE_STEP_ARCHIVE_CHANGED: the package carries ${carried}, not the ${pin.sha256} tested`);
  console.log("carries the ACE-Step code tested");
  // The pin itself, which the app checks a setup against (electron/song-engine.ts › carriedCodeSha256).
  const carriedPin = await readFile(path.join(resources, "engine", "ace-step.json")).catch(() => null);
  if (!carriedPin?.equals(await readFile(path.join(music, "engine", "ace-step.json")))) throw new Error("ACE_STEP_PIN_NOT_CARRIED: engine/ace-step.json");
  console.log("carries the pin a setup is checked against");

  // LAME ships as its own file, unchanged, outside the archive, with its license (vite.config.ts).
  const lame = path.join(resources, "app.asar.unpacked", "dist", "renderer", ...LAME_FILE.split("/"));
  if (!(await readFile(lame)).equals(await readFile(path.join(appFolder, "node_modules", "@breezystack", "lamejs", "dist", "lamejs.js")))) {
    throw new Error(`LAME_CHANGED: ${lame} isn't the package's own file`);
  }
  await readFile(path.join(path.dirname(lame), "LICENSE"));
  console.log("carries LAME as its own file, unchanged, with its license");

  // The lyrics filter's word lists, which the engine reads for every song it writes (engine/music_engine/lyrics_filter.py).
  const wordLists = path.join(music, "engine", "music_engine", "blocked_words");
  for (const file of await readdir(wordLists)) {
    const carriedList = await readFile(path.join(resources, "engine", "music_engine", "blocked_words", file)).catch(() => null);
    if (!carriedList?.equals(await readFile(path.join(wordLists, file)))) throw new Error(`WORD_LIST_NOT_CARRIED: ${file}`);
  }
  console.log("carries the lyrics filter's word lists");
}

if (appImage) {
  // After the .deb's check on the same machine, whose setup it finds: the studio, or setup where there's none.
  const running = await electron.launch({ executablePath: program, args: launchArguments, env: electronEnvironment() as Record<string, string> });
  const page = await running.firstWindow();
  try {
    await page.getByRole("heading", { name: "Make a song" }).or(page.getByRole("button", { name: "Set up" })).waitFor({ timeout: 120_000 });
    console.log(`the AppImage opens: ${firstLines(await page.locator("main").innerText())}`);
    // The .deb's builder marks the shared resources folder as a .deb's (package-type), which electron-updater
    // reads to install updates through an administrator's password: built in the other order, the AppImage
    // would carry the mark (review, 2026-11-11).
    const markedAsDeb = await running.evaluate(() => process.getBuiltinModule("node:fs").existsSync(`${process.resourcesPath}/package-type`));
    if (markedAsDeb) throw new Error("APPIMAGE_MARKED_AS_DEB: the AppImage carries resources/package-type, so it would update as a .deb does");
    console.log("the AppImage isn't marked as a .deb, so it updates itself");
  } finally {
    await mkdir(path.join(music, "local", "screens"), { recursive: true });
    // A picture, not a check: a window kept off the screen may never paint on a build machine's virtual screen (GitHub's
  // Ubuntu, 2026-11-20), so a picture that doesn't come is said, never a failure of what was checked above.
  await page.screenshot({ path: path.join(music, "local", "screens", `package-${name}.png`), timeout: 10_000 })
    .catch((error: unknown) => console.log(`no picture of the window: ${String(error).split("\n")[0]}`));
    await running.close();
  }
  process.exit(0);
}

await checkCarriedFiles();
await clearAppTraces();
if (process.platform === "darwin") {
  // Started by this script, the copy counts as part of the terminal, which macOS doesn't let change apps, so
  // it can't replace itself and asks to move to Applications before setup starts (0.1.22): answered as a
  // person who chose "Don't ask again" (electron/applications-folder.ts).
  await mkdir(appData, { recursive: true });
  await writeFile(path.join(appData, "settings.json"), JSON.stringify({ applicationsFolderDeclined: true }));
}
const running = await electron.launch({ executablePath: program, args: launchArguments, env: electronEnvironment() as Record<string, string> });
const page = await running.firstWindow();
try {
  // What the MP3 worker does: load LAME from that file at run time, and encode.
  const encoded = await page.evaluate(async (file) => {
    const loaded = await import(new URL(file, location.href).href);
    const encoder = new loaded.Mp3Encoder(1, 44_100, 192);
    return encoder.encodeBuffer(new Int16Array(44_100)).length + encoder.flush().length;
  }, LAME_FILE);
  if (!(encoded > 0)) throw new Error("LAME_UNLOADABLE: the window loaded LAME but it encoded nothing");
  console.log(`the window loads LAME from it and encodes (${encoded} bytes for a second of silence)`);
  await page.getByRole("button", { name: "Set up" }).click({ timeout: 30_000 });
  if (!canMakeSongs()) {
    // Proof that install.py ran from what the app carries: it refuses an Intel Mac, or a PC without a card.
    await page.getByText("can't make songs yet").waitFor({ timeout: 180_000 });
    console.log(firstLines(await page.locator(".setup").innerText()));
  } else {
    await makeSong(page);
    await waitForHearing(path.join(await running.evaluate(({ app }) => app.getPath("music")), APP_NAME));
  }
} catch (error) {
  await printLogs();
  throw error;
} finally {
  await mkdir(path.join(music, "local", "screens"), { recursive: true });
  // A picture, not a check: a window kept off the screen may never paint on a build machine's virtual screen (GitHub's
  // Ubuntu, 2026-11-20), so a picture that doesn't come is said, never a failure of what was checked above.
  await page.screenshot({ path: path.join(music, "local", "screens", `package-${name}.png`), timeout: 10_000 })
    .catch((error: unknown) => console.log(`no picture of the window: ${String(error).split("\n")[0]}`));
  await running.close();
}

const moved = stillBehind();
if (moved) throw new Error(moved);
