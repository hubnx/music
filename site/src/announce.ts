/**
 * Tells the engines that read IndexNow which of the site's pages a release changed (src/site.ts › INDEXNOW_KEY), so
 * Bing and the others read them within minutes rather than at their next crawl. The site's release runs it twice:
 * before the upload, `changed` prints each page whose built file isn't what the site serves; after the live checks,
 * `send` announces those. Nothing while the site is out of search. A hint, never a failed release: what couldn't be
 * sent is logged (INDEXNOW_FAILED), and the next crawl finds the page all the same.
 *
 *   pnpm exec node src/announce.ts changed
 *   pnpm exec node src/announce.ts send https://music.hubnx.com/ https://music.hubnx.com/about/
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { indexedUrls, INDEXNOW_KEY, INDEXNOW_KEY_PATH, SITE_URL } from "./site.ts";

const ENDPOINT = "https://api.indexnow.org/indexnow";
const dist = fileURLToPath(new URL("../dist", import.meta.url));
const WAIT_MS = 10_000;

/** Each page in search whose built file differs from the one served now; a page that can't be read counts as changed. */
export async function changedPages(): Promise<string[]> {
  const changed: string[] = [];
  for (const url of indexedUrls()) {
    const built = await readFile(path.join(dist, new URL(url).pathname, "index.html"), "utf8");
    const served = await fetch(url, { signal: AbortSignal.timeout(WAIT_MS) })
      .then((response) => (response.ok ? response.text() : null)).catch(() => null);
    if (served !== built) changed.push(url);
  }
  return changed;
}

/** Announces pages of this site's search set, in one request; anything else given is left out. */
export async function announce(urls: string[]): Promise<void> {
  const ours = new Set(indexedUrls());
  const urlList = urls.filter((url) => ours.has(url));
  if (!urlList.length) return;
  try {
    const response = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ host: new URL(SITE_URL).host, key: INDEXNOW_KEY, keyLocation: `${SITE_URL}${INDEXNOW_KEY_PATH}`, urlList }),
      signal: AbortSignal.timeout(WAIT_MS),
    });
    // 200: taken; 202: taken while the key is checked.
    if (response.ok) console.log(`announced to IndexNow (${response.status}): ${urlList.join(" ")}`);
    else console.warn(`INDEXNOW_FAILED: ${response.status} for ${urlList.length} pages`);
  } catch (error) {
    console.warn(`INDEXNOW_FAILED: ${(error as Error).name} for ${urlList.length} pages`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...urls] = process.argv.slice(2);
  if (command === "changed") console.log((await changedPages()).join("\n"));
  else if (command === "send") await announce(urls);
  else throw new Error(`ANNOUNCE_USAGE: changed, or send <pages>; not ${command}`);
}
