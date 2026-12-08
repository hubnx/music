/** The site's address, and what search engines are told: robots.txt, sitemap.xml, each page's robots tag. */
import { GUIDE_PATHS } from "./guide.generated.ts";

export const SITE_URL = "https://music.hubnx.com";

/** Songbrew's listing in the Microsoft Store, public from its first certification. */
export const MICROSOFT_STORE_URL = "https://apps.microsoft.com/detail/9NRK3273LC0F";

/**
 * Whether that listing is live: it answers 410 until Microsoft's certification passes
 * (`curl -sL -o /dev/null -w '%{http_code}' <MICROSOFT_STORE_URL>`). Its day is the site's one switch: the
 * Windows card leads with the Store, and the site enters search, as Songbrew is public from then on
 * (../docs/features/distribution.md › Decided). The release's live check checks the listing answers once it's on.
 */
export const MICROSOFT_STORE_LIVE = true;

/**
 * Whether the Windows card leads with the Store's copy. Off while the Store serves a version with a fault the installer
 * has fixed: 0.1.31, which stops after the first song on 8 GB cards, until the Store publishes 0.1.36 (2026-11-17,
 * caught before the first posts). Off again from 2026-11-25: the Store's copy can't finish setup
 * (Windows redirects an MSIX app's %APPDATA%, breaking uv's Python link). On again 2026-12-02: the Store published
 * 0.1.48, the first Store copy whose setup passed the gate (app/scripts/check-store-setup.ts). Turn it off again if a
 * Store copy ever has a fault the installer doesn't. Search doesn't depend on it.
 */
export const STORE_LEADS_WINDOWS = true;

/** Kept out of search results until then. Pages stay crawlable, so search engines can read the noindex. */
export const INDEXED = MICROSOFT_STORE_LIVE;

const INDEXED_PAGES = ["/", "/about/", "/suno-alternative/", ...GUIDE_PATHS];

/** Every page search engines are told of: the sitemap's, and IndexNow's (src/announce.ts). None until launch. */
export function indexedUrls(): string[] {
  return INDEXED ? INDEXED_PAGES.map((path) => `${SITE_URL}${path}`) : [];
}

export function robotsMeta(): string {
  return INDEXED ? "" : `<meta name="robots" content="noindex" />`;
}

// The installers aren't pages: crawlers took them whole, 560 MB a visit, and read as downloads (GPTBot and Amazonbot,
// 2026-11-14 and 16, as the download counter saw). Browsers and the app's updater don't read robots.txt. The longest
// matching rule wins, so the pages stay allowed (decided 2026-11-17).
const RULES = "User-agent: *\nAllow: /\nDisallow: /download/\n";

export function robotsTxt(): string {
  return INDEXED ? `${RULES}\nSitemap: ${SITE_URL}/sitemap.xml\n` : RULES;
}

/** Empty until launch. */
export function sitemapXml(): string {
  if (!INDEXED) return "";
  const urls = indexedUrls().map((url) => `  <url><loc>${url}</loc></url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/**
 * IndexNow's key for this site, served at INDEXNOW_KEY_PATH once it's in search: it proves to the engines that read
 * IndexNow (Bing, whose index feeds Copilot's answers, Yandex, Seznam, Naver) that the pages announced are ours.
 * Not a secret: anyone may read it there, and with it announce only this site's pages (hubnx's
 * src/lib/search/index-now.server.ts, the same pattern).
 */
export const INDEXNOW_KEY = "b0ac0e89be59e6f0520eb4d6f9faa256"; // gitleaks:allow: public by design, served at /<key>.txt
export const INDEXNOW_KEY_PATH = "/indexnow.txt";
