/**
 * What the update checks share: check-update.ts on a Mac and check-appimage-update.ts on Linux each open
 * an older installed copy with its window's DevTools port, serve it a newer version as the website does,
 * wait for the notice that the newer one is ready, and act on it.
 */
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium, type Page } from "playwright-core";
import type { ReleaseNote } from "../src/shared/release-notes.ts";

// The notice's button said "Restart now" until 0.1.31; a released copy updating from the website
// (check-appimage-update.ts --from-site) may say either.
const RESTART = /^Restart (now|to update)$/;

/** What the check's two copies change, which their feed carries (scripts/package.ts › notes), so the older copy's
 * What's new must show the newer's line before it installs. */
export const CHECK_NOTES: readonly ReleaseNote[] = [
  { version: "0.0.2", lines: ["The update check's newer copy."] },
  { version: "0.0.1", lines: ["The update check's older copy."] },
];

export async function waitFor(what: string, seconds: number, done: () => boolean): Promise<void> {
  for (const started = Date.now(); !done(); await sleep(1000)) {
    if (Date.now() - started > seconds * 1000) throw new Error(`UPDATE_CHECK_TIMED_OUT: ${what}, after ${seconds} s`);
  }
}

/** The older copy's window, through its DevTools port, once it listens. */
export async function appWindow(port: number): Promise<Page> {
  let lastError: unknown = null;
  for (const started = Date.now(); Date.now() - started < 60_000; await sleep(1000)) {
    try {
      const page = (await chromium.connectOverCDP(`http://127.0.0.1:${port}`)).contexts()[0]?.pages()[0];
      if (page) return page;
    } catch (error) {
      lastError = error; // not listening yet
    }
  }
  throw new Error(`UPDATE_CHECK_TIMED_OUT: the older copy's window, after 60 s (${String(lastError)})`);
}

/** The notice's words once it says `version` is ready to install; told instead to download it (a copy
 * that can't replace itself, electron/updates.ts › canReplaceItself), or of another version, fails. */
export async function readyNotice(page: Page, version: string): Promise<string> {
  const restart = page.locator("#update-notice").getByRole("button", { name: RESTART });
  const outOfReach = page.getByRole("button", { name: /^Download/ });
  await restart.or(outOfReach).waitFor({ timeout: 5 * 60_000 });
  const notice = (await page.locator("#update-notice").innerText()).replace(/\s+/g, " ");
  if (!(await restart.isVisible()) || !notice.includes(version)) throw new Error(`UPDATE_NOTICE_WRONG: "${notice}"`);
  return notice;
}

/** The notice's What's new: the newer version's lines, from its feed, and not the copy's own, before it installs;
 * pictured, then closed with Later. */
export async function whatsNewBeforeInstall(page: Page, newer: ReleaseNote, own: ReleaseNote, picture: string): Promise<string> {
  await page.locator("#update-notice").getByRole("button", { name: "What's new" }).click();
  const dialog = page.locator("dialog.whats-new[open]");
  await dialog.waitFor({ timeout: 10_000 });
  const shown = (await dialog.innerText()).replace(/\s+/g, " ");
  const missing = !shown.includes(newer.version) || newer.lines.some((line) => !shown.includes(line));
  if (missing || own.lines.some((line) => shown.includes(line))) throw new Error(`UPDATE_WHATS_NEW_WRONG: "${shown}"`);
  await page.screenshot({ path: picture });
  await dialog.getByRole("button", { name: "Later" }).click();
  await dialog.waitFor({ state: "detached" });
  return shown;
}

export async function pressRestart(page: Page): Promise<void> {
  // The app quits as the click lands, which can close the page under it.
  await page.locator("#update-notice").getByRole("button", { name: RESTART }).click().catch((error: unknown) => {
    if (!/closed/i.test(String(error))) throw error;
  });
}

/** Serves a folder's files by name, as the website serves the downloads; `served` lists each request. */
export async function serveFolder(folder: string, port: number): Promise<{ served: string[]; close: () => void }> {
  const served: string[] = [];
  const server = createServer((request, response) => {
    const file = path.join(folder, path.basename(new URL(request.url ?? "/", `http://127.0.0.1:${port}/`).pathname));
    const found = existsSync(file) && statSync(file).isFile();
    served.push(`${request.method} ${path.basename(file)} ${found ? 200 : 404}`);
    if (!found) return void response.writeHead(404).end();
    response.writeHead(200, { "Content-Length": statSync(file).size });
    if (request.method === "HEAD") return void response.end();
    createReadStream(file).pipe(response);
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  return { served, close: () => server.close() };
}
