/**
 * Where the checks of what follows a song start (check-lyric-video.ts, check-phone.ts): the app on fresh data, behind
 * whatever the developer is doing (start.ts), with the stand-in engine singing `lyrics`, and one song made at the
 * shortest length, done, its lines timed and heard (`standIn`: more of the stand-in's settings). What the app writes to its console goes into `said`; when the
 * song doesn't come, the window's words, those and the engine's log are printed, and its picture kept.
 */
import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import { _electron as electron, type ElectronApplication, type Page } from "playwright-core";
import { appFolder, electronEnvironment, electronProgram } from "./start.ts";

const local = path.resolve(appFolder, "..", "local");

export async function appWithSong(lyrics: string, said: string[], failedPicture: string, standIn: Record<string, string> = {}): Promise<{ app: ElectronApplication; window: Page }> {
  await rm(path.join(local, "app-data"), { recursive: true, force: true });
  await rm(path.join(local, "app-songs"), { recursive: true, force: true });
  // GitHub's Ubuntu 24.04 doesn't let Electron's sandbox start (.github/workflows/song-checks.yml).
  const app = await electron.launch({ executablePath: electronProgram(), args: [appFolder, ...(process.platform === "linux" ? ["--no-sandbox"] : [])],
    // A song never finishes on GitHub's Windows, even the stand-in's 6-second sample (2026-11-18): there the engine's
    // threads are dumped to its log after 90 s (engine/tests/stand_in/sitecustomize.py), which a failure prints.
    env: electronEnvironment({ STAND_IN_MUSIC_SECONDS: "2", STAND_IN_LYRICS: lyrics,
      ...(process.platform === "win32" ? { STAND_IN_DUMP_SECONDS: "90" } : { STAND_IN_FULL_LENGTH: "1" }), ...standIn }) as Record<string, string> });
  const window = await app.firstWindow();
  window.on("console", (message) => said.push(message.text()));
  await window.waitForFunction(() => document.querySelector<HTMLButtonElement>('form.make button[type="submit"]')?.disabled === false, null, { timeout: 60_000 });
  await window.getByLabel("Describe your song").fill("an upbeat pop song about a summer road trip");
  await window.locator("#length").selectOption({ index: 1 }); // the shortest length, so the check is quick
  await window.locator('form.make button[type="submit"]').click();
  try {
    await window.locator(".lyrics-row").first().waitFor({ timeout: 90_000 });
    // Done, its lines timed and heard: slower on GitHub's Windows than here, so waited for, not timed.
    await window.getByRole("button", { name: "Save as video…" }).waitFor({ timeout: 120_000 });
  } catch (error) {
    await window.screenshot({ path: failedPicture }).catch(() => undefined);
    const shown = await window.locator("body").innerText().catch(() => "(unreadable)");
    const engineLog = await readFile(path.join(local, "app-data", "logs", "engine.log"), "utf8").catch(() => "(no engine log)");
    console.error(`--- the window showed:\n${shown.slice(0, 3000)}\n--- the app said:\n${said.join("\n") || "(nothing)"}\n--- the engine's log:\n${engineLog.slice(-4000)}`);
    await app.close();
    throw error;
  }
  await window.waitForTimeout(3000);
  return { app, window };
}
