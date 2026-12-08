/**
 * Drives the installed app for the demo video while engine/demo_video.py films the screen: the setup screen,
 * Set up, the studio once set up, a song from the first style chip, and the song playing, its lyrics brought up to
 * read along; another take, up to three, while the app says a line wasn't sung, as a person would do. Not an
 * occasion: its name line was sung at 2 of 6 chorus starts in the first film (docs/features/making-songs.md › Backlog). The pointer is the screen's own, moved by
 * xdotool, so the app's hover states show as they do for a person; Playwright only finds things and waits.
 * Writes <out>/timeline.json: when each moment came, in seconds since 1970, the film's own clock, which the
 * edit cuts by (engine/demo_video.py › Timeline, the same shape).
 *
 *   node scripts/demo-video.ts --program /opt/hubnx-music/songbrew --out /root/video
 */
import { execFileSync } from "node:child_process";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { _electron as electron, type Locator, type Page } from "playwright-core";
import { heardSkipped } from "../src/lyric-lines.ts";
import { APP_NAME, type Song } from "../src/shared/app-api.ts";
import { words } from "../src/words.ts";
import { clearAppTraces } from "./app-folders.ts";
import { electronEnvironment } from "./start.ts";

const { values } = parseArgs({ options: { program: { type: "string" }, out: { type: "string" } } });
if (!values.program || !values.out) throw new Error("DEMO_VIDEO_USAGE: --program <the installed app> --out <a folder>");
const program = values.program;
const out = values.out;

// The store pictures' Windows window: 1600×900 at 120%, filling a 1920×1080 screen.
const SCALE = 1.2;
const WINDOW = { x: 0, y: 0, width: 1600, height: 900 };
const MOST_TAKES = 3;
const PLAYED_SECONDS = 45; // each take plays this long on film, before the next take or the end
const SETUP_MINUTES = 60; // as check-package.ts waits
const SONG_MINUTES = 15;
const HEARING_SECONDS = 90; // the recognizer hears a take after its lyric times come

interface Take {
  clicked: number;
  done: number;
  playing: number; // when its song's second 0 played: the moment its file starts under the film
  file: string; // the take's .flac in the songs folder
  notSung: number | null; // lines the recognizer heard skipped; null if it hadn't heard the take in time
}
interface Timeline {
  played: number; // seconds each take plays on film (PLAYED_SECONDS), for the cut's last piece
  opened: number;
  setupClicked: number;
  studio: number;
  ready: number;
  asked: number; // the idea in, Make song next
  takes: Take[];
  ended: number;
}

const now = () => Date.now() / 1000;
const timeline: Partial<Timeline> & { takes: Take[] } = { takes: [], played: PLAYED_SECONDS };
let pointer = { x: 1780, y: 1000 };

/** The screen's pointer glides to a point, eased as a hand moves, in screen pixels. */
function glideTo(x: number, y: number): void {
  const distance = Math.hypot(x - pointer.x, y - pointer.y);
  const seconds = Math.min(0.9, Math.max(0.35, distance / 1400));
  const steps = Math.max(10, Math.round(seconds * 60));
  const commands: string[] = [];
  for (let step = 1; step <= steps; step++) {
    const t = step / steps;
    const eased = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
    commands.push("mousemove", String(Math.round(pointer.x + (x - pointer.x) * eased)), String(Math.round(pointer.y + (y - pointer.y) * eased)),
      "sleep", (seconds / steps).toFixed(3));
  }
  execFileSync("xdotool", commands);
  pointer = { x, y };
}

/** The window fills the screen from its corner, with no frame (no window manager), so a page point times the scale is a screen point. */
async function glideOnto(target: Locator, at: "middle" | "right" = "middle"): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) throw new Error(`DEMO_NOT_ON_SCREEN: ${target}`);
  const x = at === "middle" ? box.x + box.width / 2 : box.x + box.width - 12;
  glideTo(Math.round(x * SCALE), Math.round((box.y + box.height / 2) * SCALE));
}

async function click(target: Locator): Promise<void> {
  await glideOnto(target);
  await sleep(300); // the hover shows before the press, as a hand's does
  execFileSync("xdotool", ["click", "1"]);
}

/** Somewhere that answers no hover, so a long wait doesn't film a lit button. */
async function rest(page: Page): Promise<void> {
  await glideOnto(page.getByRole("heading", { name: words.make.heading }), "right");
}

async function songs(folder: string): Promise<Song[]> {
  const names = (await readdir(folder).catch(() => [])).filter((name) => name.endsWith(".json") && !name.startsWith("."));
  const kept = await Promise.all(names.map(async (name) => ({ ...JSON.parse(await readFile(path.join(folder, name), "utf8")), id: name.slice(0, -".json".length) } as Song)));
  return kept.sort((first, second) => first.madeAt.localeCompare(second.madeAt));
}

/** The take now playing, by its player's address (shared/app-api.ts › songUrl), or null while none plays. */
async function playingSong(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const audio = [...document.querySelectorAll("audio")].find((candidate) => !candidate.paused);
    const address = audio?.src.match(/^song:\/\/library\/(.+)$/);
    return address ? decodeURIComponent(address[1]!) : null;
  });
}

/** When the take now playing started, from its player's position: the song's second 0 on the film's clock. */
async function playingSince(page: Page): Promise<number> {
  for (let tries = 0; tries < 20; tries++) {
    const first = await page.evaluate(() => {
      const audio = [...document.querySelectorAll("audio")].find((candidate) => !candidate.paused);
      return audio ? { at: Date.now() / 1000, position: audio.currentTime } : null;
    });
    if (first) {
      await sleep(1000);
      const second = await page.evaluate(() => [...document.querySelectorAll("audio")].find((candidate) => !candidate.paused)?.currentTime ?? 0);
      // A screen with no sound card still plays, on Chromium's stand-in output; one that doesn't would film a still song.
      if (second - first.position < 0.5) throw new Error(`DEMO_SONG_NOT_PLAYING: its position went from ${first.position} to ${second} in a second`);
      return first.at - first.position;
    }
    await sleep(250);
  }
  throw new Error("DEMO_SONG_NOT_PLAYING: no player started after the take was done");
}

/** A take: Make song, or Make another take, which hands over a take the best take first made in the background at
 * once (best-take.ts) or makes one. Which take it is comes from the player, never from the newest file: the background
 * takes are saved as they're made, so 0.1.48's first film credited takes their files' order said, not the ones playing. */
async function makeTake(page: Page, button: Locator, folder: string, number: number, previous: string | null): Promise<Take> {
  const failed = page.locator(".form-message").filter({ hasText: /\S/ });
  await click(button);
  const clicked = now();
  await rest(page);
  const deadline = Date.now() + SONG_MINUTES * 60_000;
  let playing: string | null = null;
  while (playing === null || playing === previous) {
    if (await failed.isVisible()) throw new Error(`DEMO_SONG_FAILED: ${await failed.innerText()}`);
    if (Date.now() > deadline) throw new Error(`DEMO_SONG_TOO_SLOW: take ${number} wasn't playing in ${SONG_MINUTES} minutes`);
    await sleep(200);
    playing = await playingSong(page);
  }
  const done = now();
  const since = await playingSince(page);
  // As a person reads along: the lyrics brought up, where the sung line lights.
  await page.getByRole("heading", { name: words.song.lyrics, exact: true })
    .evaluate((heading) => heading.scrollIntoView({ behavior: "smooth", block: "start" }));
  const take = (await songs(folder)).find((song) => song.id === playing);
  if (!take) throw new Error(`DEMO_TAKE_NOT_SAVED: the player plays ${playing}, which isn't in ${folder}`);
  let heard = take.heard;
  for (const until = Date.now() + HEARING_SECONDS * 1000; heard === null && Date.now() < until;) {
    await sleep(1000);
    heard = (await songs(folder)).find((song) => song.id === take.id)?.heard ?? null;
  }
  // As the window counts them: a line of vocables alone is never marked (lyric-lines.ts › heardSkipped).
  const notSung = heard ? heard.filter(heardSkipped).length : null;
  console.log(`take ${number}: ${take.title}, playing ${Math.round(done - clicked)} s after the press, ${notSung ?? "not heard"} lines not sung`);
  return { clicked, done, playing: since, file: `${take.id}.flac`, notSung };
}

await clearAppTraces();
// In view, not behind: the film runs on the card's own virtual screen, never this computer's, and xdotool's clicks must land
// on the window. Behind (electronEnvironment's default) it's see-through and click-through, so the film recorded a white
// screen and Set up was never pressed, from 11-17 until 0.1.48's film found it (2026-12-01).
const running = await electron.launch({ executablePath: program, args: ["--no-sandbox", `--force-device-scale-factor=${SCALE}`],
  env: electronEnvironment({ MUSIC_BEHIND: "0" }) as Record<string, string> });
const page = await running.firstWindow();
try {
  await running.evaluate(({ BrowserWindow }, bounds) => BrowserWindow.getAllWindows()[0]?.setBounds(bounds), WINDOW);
  const folder = path.join(await running.evaluate(({ app }) => app.getPath("music")), APP_NAME);
  const setUp = page.getByRole("button", { name: words.setUp.button });
  await setUp.waitFor({ timeout: 120_000 });
  await sleep(500);
  timeline.opened = now();
  await sleep(2500); // a moment to read the setup screen
  await click(setUp);
  timeline.setupClicked = now();
  // A press that didn't land leaves the button where it was: stop in a minute, not after setup's hour on a paid card.
  await setUp.waitFor({ state: "hidden", timeout: 60_000 }).catch(() => {
    throw new Error("DEMO_SET_UP_NOT_PRESSED: Set up is still there a minute after the press; is the window in view?");
  });
  await sleep(4000);
  glideTo(1780, 1000);

  const studio = page.getByRole("heading", { name: words.make.heading });
  const setupFailed = page.locator(".setup h1").filter({ hasText: /didn't finish/ });
  await studio.or(setupFailed).waitFor({ timeout: SETUP_MINUTES * 60_000 });
  if (await setupFailed.isVisible()) throw new Error(`DEMO_SETUP_FAILED: ${await page.locator(".setup").innerText()}`);
  timeline.studio = now();
  await rest(page);
  // "Getting ready…" while the models load, a minute or two at each open.
  const make = page.getByRole("button", { name: words.make.button, exact: true });
  await make.waitFor({ timeout: 10 * 60_000 });
  timeline.ready = now();
  await sleep(800);

  await click(page.getByRole("button", { name: words.make.examples[0]!.label, exact: true }));
  timeline.asked = now();
  await sleep(1500); // a moment to read the idea the chip wrote

  for (let number = 1; number <= MOST_TAKES; number++) {
    const button = number === 1 ? make : page.getByRole("button", { name: words.song.another });
    const take = await makeTake(page, button, folder, number, timeline.takes.at(-1)?.file.slice(0, -".flac".length) ?? null);
    timeline.takes.push(take);
    await sleep(Math.max(0, take.playing + PLAYED_SECONDS - now()) * 1000);
    if (take.notSung === 0) break;
  }
  timeline.ended = now();
} finally {
  await writeFile(path.join(out, "timeline.json"), JSON.stringify(timeline, null, 2));
  await page.screenshot({ path: path.join(out, "last.png") }).catch(() => undefined);
  await running.close();
}
