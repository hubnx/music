/**
 * Screenshots of every page at every device size, light and dark, into music/local/site-screens
 * (cleared first), for a designer's look before anything ships.
 * It also measures what eyes miss: a page that scrolls sideways, and download buttons side by side
 * that don't line up. Run against `pnpm preview`:   pnpm build && pnpm preview, then pnpm screens
 * Adapted from typing's scripts/screens.ts.
 */
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { GUIDE_PATHS } from "../src/guide.generated.ts";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"; // playwright-core brings none
const BASE_URL = process.env.BASE_URL ?? "http://localhost:4111";
const FOLDER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "local", "site-screens");
const PAGES = ["/", "/about/", "/suno-alternative/", "/feedback/", "/privacy/", "/terms/", "/licenses/", "/404.html", ...GUIDE_PATHS];
// Phone as a touch screen, tablets both ways, laptops including a short window, wide desktop.
const SIZES = [
  { name: "phone", width: 390, height: 844, touch: true },
  { name: "tablet", width: 768, height: 1024, touch: false },
  { name: "tablet-wide", width: 1024, height: 768, touch: false },
  { name: "laptop", width: 1280, height: 800, touch: false },
  { name: "laptop-short", width: 1366, height: 650, touch: false },
  { name: "wide", width: 1920, height: 1080, touch: false },
] as const;

rmSync(FOLDER, { recursive: true, force: true });
mkdirSync(FOLDER, { recursive: true });
const faults: string[] = [];
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
for (const size of SIZES) {
  for (const colorScheme of ["light", "dark"] as const) {
    const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, colorScheme, isMobile: size.touch, hasTouch: size.touch });
    const page = await context.newPage();
    for (const address of PAGES) {
      await page.goto(`${BASE_URL}${address}`, { waitUntil: "networkidle" });
      const name = `${size.name}-${colorScheme}-${address.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "home"}`;
      if (await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)) faults.push(`${name}: scrolls sideways`);
      // Cards beside one another (overlapping in height, apart in width) must hold their buttons at one top and height.
      const cards = await page.locator(".download").evaluateAll((sections) => sections.map((section) => {
        const card = section.getBoundingClientRect();
        const button = section.querySelector(".button")!.getBoundingClientRect();
        return { left: card.left, top: card.top, bottom: card.bottom, buttonTop: button.top, buttonHeight: button.height };
      }));
      const beside = cards.filter((card) => cards.some((other) => other !== card && Math.abs(other.left - card.left) > 1
        && other.top < card.bottom && card.top < other.bottom));
      const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
      if (beside.length && (spread(beside.map((card) => card.buttonTop)) > 1 || spread(beside.map((card) => card.buttonHeight)) > 1)) {
        faults.push(`${name}: the download buttons sit side by side at different heights`);
      }
      // More from Hub Nexus's cards: a row's cards share their top and height (About's list spacing once pushed all but
      // the first down by 8 px, 2026-12-16).
      const tiles = await page.locator(".more-from-hub-nexus li").evaluateAll((items) => items.map((item) => {
        const box = item.getBoundingClientRect();
        return { top: box.top, bottom: box.bottom, height: box.height };
      }));
      const uneven = tiles.some((tile) => tiles.some((other) => other !== tile && other.top < tile.bottom && tile.top < other.bottom
        && (Math.abs(other.top - tile.top) > 1 || Math.abs(other.height - tile.height) > 1)));
      if (uneven) faults.push(`${name}: More from Hub Nexus's cards in one row differ in top or height`);
      const file = path.join(FOLDER, `${name}.png`);
      if (size.touch) {
        // Chrome's full-page capture drops touch emulation: stretch the window instead (typing found it).
        await page.setViewportSize({ width: size.width, height: await page.evaluate(() => document.documentElement.scrollHeight) });
        await page.screenshot({ path: file });
        await page.setViewportSize({ width: size.width, height: size.height });
      } else {
        await page.screenshot({ path: file, fullPage: true });
      }
    }
    await context.close();
  }
}
await browser.close();
console.log(faults.length ? `FAULTS:\n${faults.join("\n")}` : "no measured faults");
console.log(`Screens: ${FOLDER}: look at each before shipping`);
if (faults.length) process.exitCode = 1;
