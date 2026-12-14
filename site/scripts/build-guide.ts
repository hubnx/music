/**
 * Writes the guide's own pages from Hub Nexus's feed of the publication: guide/index.html (the
 * contents), guide/<slug>/index.html (each page), their pictures in public/guide/images/, and the
 * list of their addresses in src/guide.generated.ts, which the sitemap and the build read. Run after
 * the guide is republished on Hub Nexus (music/local/guide/ is its source), then commit and deploy:
 *
 *   pnpm guide
 */
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cleanArticle, GUIDE_HOME, guidePagePath, imageSources, renderGuideContents, renderGuidePage, shownPages, type GuideFeed, type GuideImage } from "../src/guide-pages.ts";
import { SITE_URL } from "../src/site.ts";

const FEED_URL = "https://www.hubnx.com/api/public/publications/music-guide";
const IMAGE_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// www.hubnx.com shows a CAPTCHA to an address past 100 page reads in 5 minutes, and the computer running this build
// may share its address with other scripts and browsers; a user-agent naming itself a bot is let through (up to 300).
// Never a search engine's name: those are refused from any address but the engine's own.
const BUILD_AGENT = "hubnx-music-guide-build (bot)";

async function fetchOk(url: string): Promise<Response> {
  const response = await fetch(url, { headers: { "User-Agent": BUILD_AGENT } });
  if (!response.ok) throw new Error(`GUIDE_FETCH_FAILED: ${url} answered ${response.status}`);
  return response;
}

/** A PNG's size is in its header; another format goes without one and is sized when it loads. */
function pngSize(bytes: Buffer): { width: number; height: number } | undefined {
  const isPng = bytes.length > 24 && bytes.toString("latin1", 1, 4) === "PNG";
  return isPng ? { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) } : undefined;
}

async function copyImage(src: string): Promise<GuideImage> {
  const response = await fetchOk(src);
  const contentType = response.headers.get("content-type") ?? "";
  const type = IMAGE_TYPES[contentType.split(";")[0]!.trim()];
  if (!type) throw new Error(`GUIDE_IMAGE_TYPE: ${src} is "${contentType}"`);
  const bytes = Buffer.from(await response.arrayBuffer());
  // Named by content, so an unchanged picture keeps its name and stays cached.
  const name = `${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}.${type}`;
  writeFileSync(path.join(site, "public", "guide", "images", name), bytes);
  return { src: `${GUIDE_HOME}images/${name}`, ...pngSize(bytes) };
}

const feed = (await (await fetchOk(FEED_URL)).json()) as GuideFeed;
const pages = shownPages(feed);
if (pages.length === 0) throw new Error(`GUIDE_FEED_EMPTY: ${FEED_URL}`);
// A slug becomes a folder name: anything but plain words could write outside guide/.
for (const page of pages) if (!/^[a-z0-9-]+$/.test(page.slug)) throw new Error(`GUIDE_SLUG_UNSAFE: "${page.slug}"`);

// Everything is rewritten, so a page or picture dropped from the guide leaves nothing behind.
rmSync(path.join(site, "guide"), { recursive: true, force: true });
rmSync(path.join(site, "public", "guide"), { recursive: true, force: true });
mkdirSync(path.join(site, "public", "guide", "images"), { recursive: true });

const images = new Map<string, GuideImage>();
for (const page of pages) {
  for (const src of imageSources(cleanArticle(page.html, SITE_URL))) {
    if (!images.has(src)) images.set(src, await copyImage(src));
  }
}

mkdirSync(path.join(site, "guide"), { recursive: true });
writeFileSync(path.join(site, "guide", "index.html"), renderGuideContents(feed));
for (const page of pages) {
  mkdirSync(path.join(site, "guide", page.slug), { recursive: true });
  writeFileSync(path.join(site, "guide", page.slug, "index.html"), renderGuidePage(feed, page.slug, cleanArticle(page.html, SITE_URL, images)));
}

const paths = [GUIDE_HOME, ...pages.map((page) => guidePagePath(page.slug))];
writeFileSync(
  path.join(site, "src", "guide.generated.ts"),
  `// Written by scripts/build-guide.ts from Hub Nexus's feed; run pnpm guide to refresh.\n\nexport const GUIDE_PATHS: readonly string[] = ${JSON.stringify(paths, null, 2)};\n`,
);
console.log(`wrote the contents, ${pages.length} pages and ${images.size} pictures`);
