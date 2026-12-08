/**
 * A tour of the app's screens and dialogs, each reached as a person reaches it, on fresh data in music/local: setup
 * with the real engine's check of this computer, then the studio on the stand-in engine, empty, with a song and the
 * best take first's extra take, and its forms and dialogs. `visit` is called at each, hidden and silent; the checks
 * that read every screen (check-accessibility.ts, check-layout.ts) share it, so they see the same screens.
 */
import { rm } from "node:fs/promises";
import path from "node:path";
import { _electron as electron, type ElectronApplication, type Page } from "playwright-core";
import { appFolder, electronEnvironment, electronProgram } from "./start.ts";

export interface Visit {
  readonly page: Page;
  readonly running: ElectronApplication;
  readonly screen: string;
}

/** The screens visited, in order: a check that asks something of one names it by these. */
export const SCREENS = {
  setup: "Setup",
  studioEmpty: "Studio, empty",
  // Reached with focus on the song's row in the list as the extra take lands and redraws it (dom.ts ›
  // redrawKeepingFocus), so a check can ask where focus is.
  extraTake: "Studio, a song and the best take first's extra take",
  restyle: "Restyle",
  report: "Report this song",
  phone: "Send to your phone",
  settings: "Settings",
  feedback: "Send feedback",
  licenses: "Open-source licenses",
} as const;

const local = path.resolve(appFolder, "..", "local");

async function withApp(environment: Record<string, string>, steps: (page: Page, running: ElectronApplication) => Promise<void>): Promise<string | null> {
  await rm(path.join(local, "app-data"), { recursive: true, force: true });
  await rm(path.join(local, "app-songs"), { recursive: true, force: true });
  const running = await electron.launch({ executablePath: electronProgram(), args: [appFolder], env: electronEnvironment(environment) as Record<string, string> });
  const page = await running.firstWindow();
  const said: string[] = [];
  for (const stream of [running.process().stdout, running.process().stderr]) stream?.on("data", (chunk: Buffer) => said.push(chunk.toString()));
  page.on("pageerror", (error) => said.push(`window error: ${error.message}`));
  try {
    await steps(page, running);
    return null;
  } catch (error) {
    console.error(`FAILED: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
    console.error(`--- the app said:\n${said.join("").trim() || "(nothing)"}`);
    return String(error);
  } finally {
    await running.close();
  }
}

/** Visits every screen; returns what stopped the tour, if anything did (each is a failure). */
export async function tourScreens(visit: (at: Visit) => Promise<void>): Promise<string[]> {
  const stopped: string[] = [];
  const setup = await withApp({ MUSIC_REAL_ENGINE: "1" }, async (page, running) => {
    await page.getByRole("button", { name: "Set up" }).waitFor({ timeout: 60_000 });
    await visit({ page, running, screen: SCREENS.setup });
  });
  if (setup) stopped.push(setup);
  // The first take skips two lines and every take after sings them, so the best take first makes and offers another
  // (check-best-take.ts's way).
  const studio = await withApp({ STAND_IN_FULL_LENGTH: "1", STAND_IN_MUSIC_SECONDS: "4", STAND_IN_SKIP_LINE: "2,3", STAND_IN_SKIP_ONCE: "1", STAND_IN_REPEAT_LINES: "2" }, async (page, running) => {
    const at = (screen: string) => visit({ page, running, screen });
    await page.getByRole("heading", { name: "Make a song" }).waitFor({ timeout: 60_000 });
    await page.waitForFunction(() => !document.querySelector<HTMLButtonElement>('form.make button[type="submit"]')?.disabled, undefined, { timeout: 60_000 });
    await at(SCREENS.studioEmpty);
    await page.getByRole("button", { name: "Upbeat pop" }).click();
    await page.getByLabel("Describe your song").fill("an upbeat pop song about a summer road trip");
    await page.getByRole("button", { name: "Make song" }).click();
    await page.getByRole("button", { name: "Make another take" }).waitFor({ timeout: 120_000 });
    await page.locator(".song-item").first().focus();
    await page.getByRole("group", { name: "Takes" }).waitFor({ timeout: 180_000 });
    await at(SCREENS.extraTake);
    await page.locator(".song-actions").getByRole("button", { name: "Restyle" }).click();
    await page.locator("form.restyle").waitFor();
    await at(SCREENS.restyle);
    await page.locator("form.restyle").getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "Report this song" }).click();
    await page.getByLabel("What's wrong with it?").waitFor();
    await at(SCREENS.report);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Send to your phone…" }).click();
    await page.locator("#phone").getByRole("button", { name: "Show the code" }).waitFor();
    await at(SCREENS.phone);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByRole("heading", { name: "Settings" }).waitFor();
    await at(SCREENS.settings);
    await page.getByRole("button", { name: "Send feedback" }).click();
    await page.getByLabel("Your message").waitFor();
    await at(SCREENS.feedback);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByRole("dialog", { name: "Settings" }).getByRole("link", { name: "Licenses" }).click();
    await page.getByRole("dialog", { name: "Open-source licenses" }).locator(".license-list summary").first().waitFor();
    await at(SCREENS.licenses);
  });
  if (studio) stopped.push(studio);
  return stopped;
}
