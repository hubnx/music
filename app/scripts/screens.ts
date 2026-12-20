/**
 * Screenshots of every screen at window sizes from the smallest the app allows to a wide monitor,
 * light and dark, into music/local/screens (cleared first). Look at each before anyone else does
 * (Hub Nexus's clarity check). Run with `pnpm screens` after `pnpm build`.
 *
 * Three runs, each on fresh data in music/local: the real engine on this computer, which shows setup
 * (and, on an Intel Mac, why it can't go on); then the stand-in engine, which makes a song; then the best take
 * first's lines, on stand-in takes that skip lines or sing none. `pnpm screens best-take` takes one run alone
 * (setup, studio or best-take), replacing only its own pictures.
 */
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { _electron as electron, type ElectronApplication, type Locator, type Page } from "playwright-core";
import { readFileSync } from "node:fs";
import { CHANNELS, OPEN_SOURCE_VERSION } from "../src/shared/app-api.ts";
import { compareVersions } from "../src/shared/release-notes.ts";
import { words } from "../src/words.ts";
import { appFolder, electronEnvironment, electronProgram, watchFrontmost } from "./start.ts";
// Behind whatever the developer is doing: fails loudly if the app in front changed (start.ts › watchFrontmost).
const stillBehind = watchFrontmost();

const local = path.resolve(appFolder, "..", "local");
const folder = path.join(local, "screens");

// The smallest window the app allows (electron/main.ts), a half-screen laptop window, a laptop, a wide monitor.
const SIZES = [
  { name: "small", width: 400, height: 640 },
  { name: "half", width: 760, height: 800 },
  { name: "laptop", width: 1280, height: 800 },
  { name: "wide", width: 1920, height: 1080 },
];

async function launch(environment: Record<string, string>, settings?: object): Promise<{ running: ElectronApplication; page: Page }> {
  await rm(path.join(local, "app-data"), { recursive: true, force: true });
  await rm(path.join(local, "app-songs"), { recursive: true, force: true });
  if (settings) { // as electron/settings.ts keeps them, for a state that takes days to reach
    await mkdir(path.join(local, "app-data"), { recursive: true });
    await writeFile(path.join(local, "app-data", "settings.json"), JSON.stringify(settings));
  }
  const running = await electron.launch({ executablePath: electronProgram(), args: [appFolder], env: electronEnvironment(environment) as Record<string, string> });
  const page = await running.firstWindow();
  return { running, page };
}

/** `show`: what each picture must have in sight, scrolled to where a column or a narrow window hides it. */
async function shoot(running: ElectronApplication, page: Page, screen: string, show?: Locator): Promise<void> {
  for (const theme of ["light", "dark"] as const) {
    // Playwright holds pages to light unless told; the system theme also turns the native controls.
    await page.emulateMedia({ colorScheme: theme });
    await running.evaluate(({ nativeTheme }, chosen) => {
      nativeTheme.themeSource = chosen;
    }, theme);
    for (const size of SIZES) {
      await running.evaluate(({ BrowserWindow }, wanted) => {
        BrowserWindow.getAllWindows()[0]?.setSize(wanted.width, wanted.height);
      }, size);
      await page.waitForTimeout(250);
      await show?.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(folder, `${screen}-${size.name}-${theme}.png`), fullPage: true });
    }
  }
}

// Each run's pictures, by the number they start with.
const RUNS = { setup: /^[12][a-z]?-/, studio: /^[3-7][a-z]?-/, "best-take": /^8[a-z]?-/ } as const;
const only = process.argv[2] as keyof typeof RUNS | undefined;
if (only && !RUNS[only]) throw new Error(`pnpm screens [${Object.keys(RUNS).join(" | ")}], not ${only}`);
if (only) {
  const names = await readdir(folder).catch(() => [] as string[]);
  await Promise.all(names.filter((name) => RUNS[only].test(name)).map((name) => rm(path.join(folder, name))));
} else await rm(folder, { recursive: true, force: true });
await mkdir(folder, { recursive: true });
const runs = (name: keyof typeof RUNS) => !only || only === name;

// 1. Setting up, with the real engine: this computer's own answer.
if (runs("setup")) {
  const { running, page } = await launch({ MUSIC_REAL_ENGINE: "1" });
  await page.getByRole("button", { name: "Set up" }).waitFor();
  await shoot(running, page, "1-setup");
  await page.getByRole("button", { name: "Set up" }).click();
  await page.locator(".setup h1").filter({ hasText: /didn't finish|Set up once|can't make songs yet/ }).waitFor();
  await page.waitForTimeout(3000); // install.py checks the computer first
  await shoot(running, page, "2-setup-after");
  // A setup that stopped offers its log: the form opens with it checked and shown, the message begun. This Mac's
  // stops at its refusal, within the three minutes check-package.ts allows it; a computer that can go on goes on.
  const sendLog = page.getByRole("button", { name: words.setUp.sendLog });
  if (await sendLog.waitFor({ timeout: 180_000 }).then(() => true, () => false)) {
    await shoot(running, page, "2a-setup-stopped");
    await sendLog.click();
    const dialog = page.locator("#feedback");
    const details = dialog.locator(".feedback-details");
    const include = dialog.locator("#feedback-details");
    const sendButton = dialog.getByRole("button", { name: words.feedbackDialog.send, exact: true });
    await details.filter({ hasText: /install\.log/ }).waitFor();
    await sendButton.waitFor();
    const preview = (await details.innerText()).trim();
    const computerLine = new RegExp(`^Computer: .+, (?:\\d+ GB memory|${words.computerDetails.unknownMemory}), (?:\\d+\\.\\d+ GB free|${words.computerDetails.unknownFreeDisk})$`, "m");
    if (/^Computer: not known yet$/m.test(preview) || !computerLine.test(preview) || !/^Song engine: stopped \(/m.test(preview)) {
      throw new Error(`stopped setup preview missed local computer details:\n${preview}`);
    }
    if (!(await include.isChecked())) throw new Error("stopped setup feedback opened without details checked");
    await shoot(running, page, "2b-setup-send-log");
    await include.uncheck();
    await details.waitFor({ state: "hidden" });
    if (await include.isChecked()) throw new Error("stopped setup feedback kept details checked after uncheck");
    if (!(await sendButton.isEnabled())) throw new Error("stopped setup feedback must not press Send");
    await dialog.getByRole("button", { name: words.feedbackDialog.cancel, exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
  }
  await running.close();
}

// 2. The studio, on the stand-in engine: What's new on a new version's first open, while its models load, empty,
// making a song, the song, another take of it, Settings, and a downloaded update's notice.
if (runs("studio")) {
  // Set up eight days ago, so the first week's check-in shows as the studio opens (electron/first-week.ts), after
  // What's new for the versions since 0.1.30, the last one opened (electron/main.ts › whatsNew).
  const eightDaysAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
  // The models' load lasts long enough for the rename note's and What's new's eight pictures each, then the loading ones.
  const { running, page } = await launch({ STAND_IN_MUSIC_SECONDS: "4", STAND_IN_LOAD_SECONDS: "40", STAND_IN_FULL_LENGTH: "1", STAND_IN_SKIP_LINE: "1", STAND_IN_REPEAT_LINES: "2" },
    { firstWeek: { since: eightDaysAgo, songKeys: ["a", "b", "c", "d", "e", "f"], takes: 9, askedAt: null }, openedVersion: "0.1.30",
      computer: "Apple M3 Pro, 36 GB", setupTime: { seconds: 840, runs: 2, lastSeen: null, finished: true } });
  // A copy from before the rename is told first (src/whats-new-view.ts › openRenameNote), then What's new for the rest.
  await page.getByRole("dialog", { name: /is now hubnx Music/ }).waitFor({ timeout: 60_000 });
  await shoot(running, page, "3-renamed-note");
  await page.getByRole("button", { name: "OK" }).click();
  // From the launch's version, the open-source note comes next (src/whats-new-view.ts › openOpenSourceNote).
  const appVersion: string = JSON.parse(readFileSync(path.join(appFolder, "package.json"), "utf8")).version;
  if (compareVersions(appVersion, OPEN_SOURCE_VERSION) >= 0) {
    await page.getByRole("dialog", { name: /is open source now/ }).waitFor({ timeout: 60_000 });
    await shoot(running, page, "3-open-source-note");
    await page.getByRole("button", { name: "Close" }).click();
  }
  await page.getByRole("dialog", { name: /What's new/ }).waitFor({ timeout: 60_000 });
  await shoot(running, page, "3-whats-new-first-open");
  await page.getByRole("button", { name: "OK" }).click();
  await page.getByRole("button", { name: "Getting ready…" }).waitFor({ timeout: 60_000 });
  await page.getByRole("button", { name: "Tell us" }).waitFor({ timeout: 60_000 }); // once the engine is ready (src/main.ts › firstOpen)
  await shoot(running, page, "3a-studio-check-in");
  // Send just my numbers: the whole message shown before anything goes; canceled here, so the strip stays.
  await page.getByRole("button", { name: "Send just my numbers" }).click();
  await page.getByRole("dialog", { name: "Send just my numbers" }).waitFor();
  await shoot(running, page, "3c-check-in-numbers");
  await page.getByRole("dialog", { name: "Send just my numbers" }).getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Not now" }).click();
  await page.getByRole("button", { name: "Make song" }).waitFor({ timeout: 60_000 });
  await shoot(running, page, "3-studio-empty");
  // An occasion picked: its idea, and the name box saying the line the chorus will start with.
  await page.getByRole("button", { name: "Birthday", exact: true }).click();
  await page.getByLabel("Their name").fill("Maya");
  await shoot(running, page, "3b-studio-occasion");
  await page.getByRole("button", { name: "Upbeat pop" }).click(); // a style picked instead puts the name box away
  await page.getByLabel("Describe your song").fill("an upbeat pop song about a summer road trip");
  await page.getByRole("button", { name: "Make song" }).click();
  await page.getByText(/Making the music/).waitFor({ timeout: 60_000 });
  await shoot(running, page, "4-making");
  await page.getByRole("button", { name: "Make another take" }).waitFor({ timeout: 60_000 });
  // Save as MP3 and WAV start by fetching the song from the window, which Chromium refused until
  // song:// was CORS-enabled (review, 2026-11-02); the save dialog itself can't be driven from here.
  const songAddress = await page.locator(".player-bar audio").getAttribute("src");
  const fetched = await page.evaluate(async (address) => (await (await fetch(address!)).arrayBuffer()).byteLength, songAddress);
  if (!fetched) throw new Error(`the window couldn't fetch ${songAddress}`);
  console.log(`fetched ${songAddress}: ${fetched} bytes`);
  await shoot(running, page, "5-song");
  await page.getByRole("button", { name: "Make another take" }).click();
  await page.getByRole("group", { name: "Takes" }).waitFor({ timeout: 60_000 });
  await page.getByRole("button", { name: "Make another take" }).waitFor({ timeout: 60_000 });
  await shoot(running, page, "5b-takes");
  await page.locator(".song-actions").getByRole("button", { name: "Restyle" }).click();
  await page.locator("form.restyle").getByRole("button", { name: "Acoustic" }).click();
  await shoot(running, page, "5d-restyle");
  await page.locator("form.restyle").getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Report this song" }).click();
  await page.getByLabel("What's wrong with it?").fill("The second verse has a word in it that shouldn't be there.");
  await shoot(running, page, "5c-report");
  await page.keyboard.press("Escape");
  // Send to your phone: what the computer will ask, then the code (the phone's side: check-phone.ts).
  const phone = page.locator("#phone");
  await page.getByRole("button", { name: "Send to your phone…" }).click();
  await phone.getByRole("button", { name: "Show the code" }).waitFor();
  await shoot(running, page, "5e-phone-start");
  await phone.getByRole("button", { name: "Show the code" }).click();
  await phone.locator(".phone-code svg").waitFor();
  await shoot(running, page, "5f-phone-code");
  await phone.getByRole("button", { name: "Stop" }).click();
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("heading", { name: "Settings" }).waitFor();
  await shoot(running, page, "6-settings");
  await page.getByRole("button", { name: "Send feedback" }).click();
  await page.getByLabel("Your message").fill("The slider jumps back to the start when I drag it.");
  await page.getByLabel("Include details about this computer").check();
  await page.locator(".feedback-details").waitFor();
  await shoot(running, page, "6b-feedback");
  await page.keyboard.press("Escape");
  // The open-source licenses, in the app (licenses-view.ts): opened from Settings › About, one entry open to its text.
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("dialog", { name: "Settings" }).getByRole("link", { name: "Licenses" }).click();
  const licenses = page.getByRole("dialog", { name: "Open-source licenses" });
  await licenses.locator(".license-list summary").first().waitFor();
  await licenses.locator(".license-list summary", { hasText: "electron-updater" }).click();
  await shoot(running, page, "6c-licenses");
  await licenses.getByRole("button", { name: "Done" }).click();
  await page.keyboard.press("Escape");
  // Sent as electron/main.ts sends them once electron/updates.ts has news of a newer version, with what it and the
  // version between change (its feed's notes): out of this copy's reach, then ready.
  const notes = [
    { version: "0.2.0", lines: ["Fix this line: make a skipped line again, in its place in the song.", "The best take comes first: hubnx Music makes another take and shows the one that sang more."] },
    { version: "0.1.33", lines: ["Fewer lines marked Not sung in songs with long notes."] },
  ];
  for (const state of ["out_of_reach", "ready"] as const) {
    await running.evaluate(({ BrowserWindow }, [channel, news]) => {
      BrowserWindow.getAllWindows()[0]?.webContents.send(channel, news);
    }, [CHANNELS.updateChanged, { state, version: "0.2.0", notes }] as const);
    await page.locator("#update-notice").getByRole("button", { name: state === "ready" ? "Restart to update" : /^Download/ }).waitFor();
    await shoot(running, page, `7-update-${state.replaceAll("_", "-")}`);
  }
  await page.locator("#update-notice").getByRole("button", { name: "What's new" }).click();
  await page.getByRole("dialog", { name: /What's new/ }).waitFor();
  await shoot(running, page, "7b-whats-new-before-install");
  await page.getByRole("button", { name: "Later" }).click();
  await page.getByRole("button", { name: "Settings" }).click();
  await page.locator(".update-row").getByRole("button", { name: "Restart to update" }).waitFor();
  await page.locator(".update-row").scrollIntoViewIfNeeded(); // the Mac menu's Check for Updates… opens Settings there too
  await shoot(running, page, "7c-settings-update-ready");
  await running.close();
}

// 3. The best take first's lines (src/best-take-view.ts), each held long enough for every size and theme: another
// take being made, the offer, Make another take claiming it, a take with no singing tried again and the take that
// sang offered over it, and every take without singing.
if (runs("best-take")) {
  // Six lines, so two skipped is a take that skipped lines, not one with little singing (hearing.py › Heard).
  const lyrics = "[Verse]\nOn the open road\nWith the windows down\nThe radio on\n[Chorus]\nSing it loud\nAll the way to town\nSing it loud";
  const makeSong = async (page: Page) => {
    await page.getByLabel("Describe your song").fill("an upbeat pop song about a summer road trip");
    await page.getByRole("button", { name: "Make song" }).click();
  };
  {
    // A take lasts long enough that another being made outlasts the eight pictures.
    const { running, page } = await launch({ STAND_IN_MUSIC_SECONDS: "15", STAND_IN_LYRICS: lyrics, STAND_IN_SKIP_LINE: "2,3", STAND_IN_SKIP_ONCE: "1" });
    await page.getByRole("button", { name: "Make song" }).waitFor({ timeout: 60_000 });
    await makeSong(page);
    await page.locator(".best-take-making").waitFor({ timeout: 90_000 });
    await shoot(running, page, "8-best-take-making", page.locator(".best-take-making"));
    await page.locator(".notice.best-take").waitFor({ timeout: 90_000 });
    await shoot(running, page, "8a-best-take-offer", page.locator(".notice.best-take"));
    await page.getByRole("button", { name: "Play take 2" }).click();
    await page.locator(".best-take-making").waitFor({ timeout: 90_000 }); // a quick take allows a second
    await page.getByRole("button", { name: "Make another take" }).click();
    await page.getByText("Your next take is on its way…").waitFor();
    await shoot(running, page, "8b-best-take-claimed", page.locator(".progress"));
    await running.close();
  }
  {
    const { running, page } = await launch({ STAND_IN_MUSIC_SECONDS: "15", STAND_IN_LYRICS: lyrics, STAND_IN_SKIP_LINE: "all", STAND_IN_SKIP_ONCE: "1" });
    await page.getByRole("button", { name: "Make song" }).waitFor({ timeout: 60_000 });
    await makeSong(page);
    await page.locator(".best-take-making").waitFor({ timeout: 90_000 });
    await shoot(running, page, "8c-best-take-retrying", page.locator(".best-take-making"));
    await page.locator(".notice.best-take").waitFor({ timeout: 90_000 });
    await shoot(running, page, "8d-best-take-clearer", page.locator(".notice.best-take"));
    await running.close();
  }
  {
    const { running, page } = await launch({ STAND_IN_MUSIC_SECONDS: "3", STAND_IN_LYRICS: lyrics, STAND_IN_SKIP_LINE: "all" });
    await page.getByRole("button", { name: "Make song" }).waitFor({ timeout: 60_000 });
    await makeSong(page);
    await page.locator(".notice.best-take").filter({ hasText: "couldn't make out much singing" }).waitFor({ timeout: 120_000 });
    await shoot(running, page, "8e-best-take-no-singing", page.locator(".notice.best-take"));
    await running.close();
  }
}

console.log(`Screens: ${folder}`);

const moved = stillBehind();
if (moved) throw new Error(moved);
