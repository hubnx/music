/**
 * Checks Send to your phone as a person meets it (the server and its security design: electron/phone-server.ts), on
 * the stand-in engine with a full-length song. The phones are windows
 * of the app's own Chromium, each with its own cookies and a phone's size and browser name (an iPhone's and an
 * Android phone's), hidden as the app is.
 * - The song's Send to your phone… says what the computer will ask, then shows the code and its address.
 * - The first phone opens it on that song, the key out of its address bar; the window says a phone is in.
 * - It plays from a pressed line, which lights; it gets the MP3 and the video, the same files the window saves.
 * - A second phone with the same code is told it was used; with a new code it gets in.
 * - Stop closes it: the phones' page says so, and nothing answers any more.
 * - The counts are kept for Send just my numbers.
 * Pictures in music/local/screens/ (11-phone-*.png); it fails loudly.
 *
 *   pnpm build && pnpm exec node scripts/check-phone.ts
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ElectronApplication, Page } from "playwright-core";
import type { PhoneCounts } from "../src/shared/app-api.ts";
import { appWithSong } from "./stand-in-song.ts";
import { appFolder, watchFrontmost } from "./start.ts";
// Behind whatever the developer is doing: fails loudly if the app in front changed (start.ts › watchFrontmost).
const stillBehind = watchFrontmost();
// Pictures without waiting for web fonts, which these pages have none of: on GitHub's Ubuntu that wait never ended on
// the used-code page, and the check timed out there with every step passed (run 44227656206, 2026-11-18).
process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY = "1";

const local = path.resolve(appFolder, "..", "local");
const screens = path.join(local, "screens");
const failures: string[] = [];
const said: string[] = [];

function check(passed: boolean, line: string): void {
  console.log(`${passed ? "ok" : "FAILED"}: ${line}`);
  if (!passed) failures.push(line);
}

// Side by side, never one over the other, so each paints (start.ts's rule: a window that must paint sits in view of
// no one rather than hidden).
const PHONES = {
  iphone: { x: 0, width: 390, height: 844, agent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1" },
  android: { x: 420, width: 360, height: 780, agent: "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36" },
} as const;

/** A phone: a window of its own, its own cookies (a partition), a phone's size and browser name, unseen and silent. */
async function phone(app: ElectronApplication, name: keyof typeof PHONES, url: string): Promise<Page> {
  const opened = app.waitForEvent("window");
  await app.evaluate(({ BrowserWindow }, { url: address, partition, x, width, height, agent }) => {
    // Painted though unseen: on GitHub's Ubuntu the second phone's picture never came, its window held back as if
    // hidden (run 44230415531, 2026-11-18).
    const window = new BrowserWindow({ x, y: 0, width, height, show: false, paintWhenInitiallyHidden: true, webPreferences: { partition, backgroundThrottling: false } });
    window.webContents.setUserAgent(agent);
    window.webContents.setAudioMuted(true);
    window.setOpacity(0); // painted for its pictures, never seen or given focus (start.ts › watchFrontmost)
    window.setIgnoreMouseEvents(true);
    window.showInactive();
    void window.loadURL(address);
  }, { url, partition: `phone-${name}`, ...PHONES[name] });
  const page = await opened;
  await page.waitForLoadState();
  return page;
}

/** A phone's picture, to look at. On GitHub's Ubuntu a phone's window can fail to paint for one (runs 44230415531 and
 * 44231044977, 2026-11-18, every step of the feature passing): there it's said and skipped, as the pictures are looked
 * at from this Mac's run; anywhere else a missing picture fails the check. */
async function picture(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: path.join(screens, name), timeout: 15_000 }).catch((error: unknown) => {
    if (process.platform !== "linux") throw error;
    console.log(`picture skipped (the window didn't paint on this Linux): ${name}`);
  });
}

/** The file behind a phone's Save link, fetched as the phone would: its type, name, size and first bytes. */
async function savedFile(page: Page) {
  const link = page.locator("a.button.primary");
  await link.waitFor({ timeout: 300_000 });
  const href = await link.getAttribute("href");
  return page.evaluate(async (where) => {
    const response = await fetch(where!);
    const bytes = new Uint8Array(await response.arrayBuffer());
    return { status: response.status, type: response.headers.get("content-type"), disposition: response.headers.get("content-disposition"),
      size: bytes.length, head: String.fromCharCode(...bytes.slice(0, 12)) };
  }, href);
}

const { app, window: studio } = await appWithSong("[Verse]\nOn the open road\nWith the windows down\nThe radio on\n[Chorus]\nSing it loud\nAll the way to town",
  said, path.join(screens, "11-phone-failed.png"));
let iphone: Page | null = null;
let android: Page | null = null;
try {
  const title = await studio.evaluate(async () => (await window.music.songs())[0]!.title);
  // From the song: what the computer will ask first, then the code.
  await studio.getByRole("button", { name: "Send to your phone…" }).click();
  const dialog = studio.locator("#phone");
  await dialog.getByRole("button", { name: "Show the code" }).waitFor();
  const asks = await dialog.innerText();
  check(process.platform === "linux" || asks.includes("choose Allow"), "the dialog says what the computer will ask, before the code");
  await dialog.getByRole("button", { name: "Show the code" }).click();
  const address = dialog.locator(".phone-address");
  await address.waitFor();
  const url = await address.innerText();
  check(/^http:\/\/(10|172|192)\.[\d.]+:\d+\/k\/[A-Za-z0-9_-]{22}$/.test(url) && await dialog.locator(".phone-code svg[role=img]").count() === 1,
    `the code and its address, on a home network's address with a 128-bit key: ${url.replace(/\/k\/.*/, "/k/…")}`);
  await studio.screenshot({ path: path.join(screens, "11-phone-code.png") });

  // The first phone: in, on that song, the key gone from its address bar.
  iphone = await phone(app, "iphone", url);
  await iphone.locator("h1").waitFor();
  check(await iphone.locator("h1").innerText() === title && !iphone.url().includes("/k/"), `the phone opens on the song ("${title}"), the key out of its address bar`);
  await dialog.getByText("Your phone is connected.").waitFor();
  check(await studio.locator("#phone-notice").innerText().then((text) => text.includes("open to your phone")), "the window says a phone is in, with Stop above the studio");
  await studio.screenshot({ path: path.join(screens, "11-phone-connected.png") });

  // Plays from a pressed line, which lights.
  await iphone.locator(".lyrics-line.timed").first().click();
  await iphone.locator(".now-sung").waitFor({ timeout: 15_000 });
  // Lit as the eye sees it, not only marked: its color differs from an unlit line's (a class with no style once passed).
  const colours = await iphone.evaluate(() => [".now-sung .lyrics-line", ".lyrics-row:not(.now-sung) .lyrics-line"]
    .map((selector) => getComputedStyle(document.querySelector(selector)!).backgroundColor));
  check(colours[0] !== colours[1], `a pressed line plays and lights (${colours[0]} against ${colours[1]})`);
  await picture(iphone, "11-phone-song-light.png");

  // The MP3 and the video, as the window saves them.
  await iphone.getByRole("button", { name: "Get the MP3" }).click();
  const mp3 = await savedFile(iphone);
  check(mp3.status === 200 && mp3.type === "audio/mpeg" && mp3.head.startsWith("ID3") && (mp3.disposition ?? "").startsWith("attachment;") && mp3.size > 100_000,
    `the MP3 saves: ${(mp3.size / 1e6).toFixed(1)} MB, its title and lyrics tagged, named after the song`);
  // Back on the song, its page fresh: the video's button.
  await iphone.evaluate(() => location.reload());
  await iphone.getByRole("button", { name: "Make the video" }).waitFor();
  await iphone.getByRole("button", { name: "Make the video" }).click();
  await iphone.getByText(/Making it…/).waitFor({ timeout: 30_000 });
  await picture(iphone, "11-phone-making-light.png");
  const video = await savedFile(iphone);
  check(video.status === 200 && video.type === "video/mp4" && video.head.slice(4, 8) === "ftyp" && video.size > 100_000,
    `the video saves: ${(video.size / 1e6).toFixed(1)} MB, an MP4`);

  // A second phone with the same code: told it was used. With a new code: in.
  android = await phone(app, "android", url);
  check((await android.content()).includes("This code no longer works"), "a second phone with a used code is told so, and what to do");
  await picture(android, "11-phone-used.png");
  await dialog.getByRole("button", { name: "Connect another phone" }).click();
  await address.waitFor();
  const second = await address.innerText();
  check(second !== url, "Connect another phone makes a new code");
  await android.goto(second);
  await android.locator("h1").waitFor();
  await dialog.getByText("2 phones are connected.").waitFor();
  check(true, "the second phone gets in with the new code; the window counts two");

  // The list at a small phone's width, light and dark.
  await android.evaluate(() => { location.hash = ""; });
  await android.locator(".song-row").first().waitFor();
  await picture(android, "11-phone-list-light.png");
  // Playwright holds each page to light unless told otherwise, as screens.ts does.
  for (const page of [android, iphone]) await page.emulateMedia({ colorScheme: "dark" });
  await picture(android, "11-phone-list-dark.png");
  await picture(iphone, "11-phone-song-dark.png");
  for (const page of [android, iphone]) await page.emulateMedia({ colorScheme: "light" });
  check(await android.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "nothing runs off the side at 360 px");

  // Stop: the window's notice and dialog go, the phones' page says so, and nothing answers any more.
  await dialog.getByRole("button", { name: "Stop" }).click();
  await studio.locator("#phone-notice").waitFor({ state: "hidden" });
  check(!(await dialog.evaluate((element) => (element as HTMLDialogElement).open)), "Stop closes the dialog and the notice");
  await android.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await android.getByText("stopped sharing with this phone").waitFor({ timeout: 20_000 }); // after its tries (phone.ts › TRIES)
  await picture(android, "11-phone-closed.png");
  check(true, "the phone's page says sharing stopped, and how to open it again");
  const answered = await fetch(new URL(url).origin).then(() => true, () => false);
  check(!answered, "nothing answers on the address once stopped");

  const settings = JSON.parse(await readFile(path.join(local, "app-data", "settings.json"), "utf8")) as { phone?: PhoneCounts };
  const counts = settings.phone;
  check(counts?.sessions === 2 && counts.connected === 2 && counts.played >= 1 && counts.saved === 2 && counts.noPhone === 0,
    `counted for Send just my numbers: ${JSON.stringify(counts)}`);
} catch (error) {
  failures.push(String(error));
  await studio.screenshot({ path: path.join(screens, "11-phone-failed.png") }).catch(() => undefined);
  const shown = await studio.locator("body").innerText().catch(() => "(unreadable)");
  const onPhone = await (android ?? iphone)?.locator("body").innerText().catch(() => "(unreadable)");
  console.error(`${String(error)}\n--- the window showed:\n${shown.slice(0, 3000)}\n--- the phone showed:\n${onPhone ?? "(no phone)"}\n--- the app said:\n${said.join("\n") || "(nothing)"}`);
} finally {
  await app.close();
}
const moved = stillBehind();
if (moved) failures.push(moved);
if (failures.length) {
  console.error(`${failures.length} phone checks failed`);
  process.exit(1);
}
console.log("phone checks passed");
