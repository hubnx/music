/**
 * Draws every icon from music/brand/favicon.svg, the one source:
 * - build-resources/icon.png, 1024 px, which electron-builder turns into the Mac and Windows icons.
 *   On Apple's grid for Mac app icons, the tile is 824 px inside the 1024 px canvas.
 * - the website's: site/public/favicon.svg (a copy), and apple-touch-icon.png (180 px) and
 *   icon-512.png as full-bleed squares, because iOS and hubnx.com round the corners themselves.
 * - the Microsoft Store package's logos, build-resources/appx/ (electron-builder's folder for them):
 *   each drawn at the size Windows shows it, as Write learned (a 44 px picture shrunk to the taskbar's 24
 *   went gray), the tile with its rounded corners on a clear ground.
 * Run after changing the favicon:   pnpm exec node scripts/render-icons.ts
 * Copied from hubnx Typing's render-icons.ts, until a third app's copy extracts it.
 */
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { appFolder } from "./start.ts";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"; // playwright-core brings none
const CANVAS = 1024;
const TILE = 824;
const favicon = readFileSync(path.join(appFolder, "..", "brand", "favicon.svg"), "utf8");
// The favicon's 56-unit tile sits in a 64-unit canvas, so the whole picture is drawn 64/56 the tile.
const drawn = (TILE * 64) / 56;

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: CANVAS, height: CANVAS } });
await page.setContent(`<body style="margin:0;background:transparent;display:grid;place-items:center;height:${CANVAS}px">${
  favicon.replace("<svg ", `<svg width="${drawn}" height="${drawn}" style="display:block" `)}</body>`);
mkdirSync(path.join(appFolder, "build-resources"), { recursive: true });
const file = path.join(appFolder, "build-resources", "icon.png");
await page.screenshot({ path: file, omitBackground: true });
console.log(`drew ${file}`);

// The site's: the tile alone (its 56 units of the 64), corners squared.
const site = path.join(appFolder, "..", "site", "public");
for (const part of ['viewBox="0 0 64 64"', 'rx="14"']) {
  if (!favicon.includes(part)) throw new Error(`FAVICON_SHAPE_CHANGED: ${part} is gone; update the site's crop in render-icons.ts`);
}
const square = favicon.replace('viewBox="0 0 64 64"', 'viewBox="4 4 56 56"').replace('rx="14"', 'rx="0"');
mkdirSync(site, { recursive: true });
copyFileSync(path.join(appFolder, "..", "brand", "favicon.svg"), path.join(site, "favicon.svg"));
for (const { name, size } of [{ name: "apple-touch-icon.png", size: 180 }, { name: "icon-512.png", size: 512 }]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0">${square.replace("<svg ", `<svg width="${size}" height="${size}" style="display:block" `)}</body>`);
  await page.screenshot({ path: path.join(site, name) });
  console.log(`drew ${path.join(site, name)}`);
}

// The Store package's logos, by the names electron-builder's MSIX target looks for; a target size or a
// scale in the name makes it index them, so Windows picks the one drawn for the size it shows.
const appx = path.join(appFolder, "build-resources", "appx");
mkdirSync(appx, { recursive: true });
const LOGOS: { name: string; width: number; height: number }[] = [
  { name: "StoreLogo.png", width: 50, height: 50 },
  { name: "StoreLogo.scale-200.png", width: 100, height: 100 },
  { name: "Square44x44Logo.png", width: 44, height: 44 },
  ...[16, 24, 32, 48, 256].flatMap((size) => [
    { name: `Square44x44Logo.targetsize-${size}.png`, width: size, height: size },
    { name: `Square44x44Logo.targetsize-${size}_altform-unplated.png`, width: size, height: size },
  ]),
  { name: "Square150x150Logo.png", width: 150, height: 150 },
  { name: "Square150x150Logo.scale-200.png", width: 300, height: 300 },
  { name: "Wide310x150Logo.png", width: 310, height: 150 },
  { name: "Wide310x150Logo.scale-200.png", width: 620, height: 300 },
];
for (const { name, width, height } of LOGOS) {
  // The whole favicon (its tile and margin) as tall as the logo, centered: the wide one has clear sides. A
  // page of its own size each: a resized page's clear-ground screenshot repeated its top band (2026-11-11).
  const logo = await browser.newPage({ viewport: { width, height } });
  await logo.setContent(`<body style="margin:0;background:transparent;display:grid;place-items:center;height:${height}px">${
    favicon.replace("<svg ", `<svg width="${height}" height="${height}" style="display:block" `)}</body>`);
  await logo.screenshot({ path: path.join(appx, name), omitBackground: true });
  await logo.close();
}
console.log(`drew ${LOGOS.length} Store logos in ${appx}`);
await browser.close();
