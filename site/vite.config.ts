/**
 * Builds music.hubnx.com: static pages whose shared parts (`<!--header-->` and the like) are written
 * in at build time, so they're in the HTML for search engines and nothing shifts as scripts arrive.
 * Links that leave the site open a new tab (src/external-links.ts).
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { interpreterNotice, pythonNotices } from "../app/electron/python-notices.ts";
import type { AppNotices } from "../app/scripts/app-notices.ts";
import { type ExtraNotice, licensesPage } from "@hubnx/web-parts/licenses";
import { microsoftStoreDataFolder } from "../app/electron/microsoft-store.ts";
import { APP_ID, APP_NAME, DATA_FOLDER_NAME, DOWNLOAD_GIGABYTES, WEBSITE_PAGES } from "../app/src/shared/app-api.ts";
import { words } from "../app/src/words.ts";
import { renderDownloads } from "./src/downloads.ts";
import { renderExamples } from "./src/examples.ts";
import { renderFeedbackForm } from "./src/feedback-form.ts";
import { openOutboundLinksInNewTab } from "./src/external-links.ts";
import { withSharePicture } from "./src/share-picture.ts";
import { renderFooter } from "./src/footer.ts";
// Hub Nexus's one list of its apps, drawn as cards (2026-12-16: never a copy here); a change to it reaches
// this site when the pin in package.json moves.
import { moreFromHubNexus } from "@hubnx/web-parts/more-from-hub-nexus";
import { GUIDE_PATHS } from "./src/guide.generated.ts";
import { renderHeader } from "./src/header.ts";
import { renderIconLinks } from "./src/icons.ts";
import { INDEXED, INDEXNOW_KEY, INDEXNOW_KEY_PATH, robotsMeta, robotsTxt, SITE_URL, sitemapXml } from "./src/site.ts";

const PARTS: Record<string, () => string> = {
  header: renderHeader,
  footer: renderFooter,
  icons: renderIconLinks,
  robots: robotsMeta,
  downloads: renderDownloads,
  examples: renderExamples,
  moreFromHubNexus: () => moreFromHubNexus({ self: "music" }),
  // The app's own wording, so the site and the app never disagree about who owns a song.
  rights: () => words.settingsDialog.rights,
  feedback: renderFeedbackForm,
  // Left for the licenses page's own step (licensesPage, below), which fills it once the bundle is complete.
  licenses: () => "<!--licenses-->",
};

// The app's own figures for setup's download on each system, and the time each takes on a 100 Mbps
// line, rounded up to 5 minutes, so the pages say what the app says. A PC (Windows or Linux, an NVIDIA
// card) is given the larger of the two, which are within a gigabyte of each other.
const minutes = (gigabytes: number) => Math.ceil((gigabytes * 8000) / 100 / 60 / 5) * 5;
const PC_GIGABYTES = Math.max(DOWNLOAD_GIGABYTES.windows, DOWNLOAD_GIGABYTES.linux);
const SETUP_FIGURES: Record<string, string> = {
  "%MAC_GIGABYTES%": String(DOWNLOAD_GIGABYTES.mac),
  "%PC_GIGABYTES%": String(PC_GIGABYTES),
  "%MAC_MINUTES%": String(minutes(DOWNLOAD_GIGABYTES.mac)),
  "%PC_MINUTES%": String(minutes(PC_GIGABYTES)),
};

function prerender(): Plugin {
  return {
    name: "music-prerender",
    transformIndexHtml(html) {
      const page = html
        // A part named but not known fails the build, rather than leaving a page without it (2026-11-05).
        .replace(/<!--([a-zA-Z]+)-->/g, (_comment, name: string) => {
          const part = PARTS[name];
          if (!part) throw new Error(`no part called ${name} for <!--${name}-->`);
          return part();
        })
        .replaceAll("%SITE_URL%", SITE_URL)
        .replaceAll("%APP_NAME%", APP_NAME)
        // Where the app keeps its logs: a folder that kept the app's first name, and another in each store's copy.
        .replaceAll("%DATA_FOLDER%", DATA_FOLDER_NAME)
        .replaceAll("%MAC_APP_STORE_DATA%", `~/Library/Containers/${APP_ID}/Data/Library/Application Support/${DATA_FOLDER_NAME}`)
        .replaceAll("%MICROSOFT_STORE_DATA%", microsoftStoreDataFolder("%LOCALAPPDATA%", DATA_FOLDER_NAME))
        .replaceAll("%GITHUB_URL%", WEBSITE_PAGES.github)
        .replace(/%(MAC|PC)_(GIGABYTES|MINUTES)%/g, (token) => SETUP_FIGURES[token]!);
      return withSharePicture(openOutboundLinksInNewTab(page, SITE_URL), SITE_URL);
    },
    generateBundle() {
      const sitemap = sitemapXml();
      if (sitemap) this.emitFile({ type: "asset", fileName: "sitemap.xml", source: sitemap });
      if (INDEXED) this.emitFile({ type: "asset", fileName: INDEXNOW_KEY_PATH.slice(1), source: INDEXNOW_KEY });
      this.emitFile({ type: "asset", fileName: "robots.txt", source: robotsTxt() });
    },
  };
}

const page = (file: string) => fileURLToPath(new URL(file, import.meta.url));

/**
 * /licenses/ (every Hub Nexus app's site carries one): the app's list, made by its build from the files it ships
 * (app/scripts/app-notices.ts: build the app first), then Python and the packages the Mac App Store's copy carries,
 * read from their own files (app/scripts/carried-python.ts builds them), and Chromium's notices as a page of their own.
 * The shared plugin adds the site's own packages and checks the page once written.
 */
function appLicenses(): { first: ExtraNotice[]; extras: ExtraNotice[]; chromium: string } {
  const app = fileURLToPath(new URL("../app/", import.meta.url));
  const listFile = `${app}dist/licenses.json`;
  if (!existsSync(listFile)) throw new Error("LICENSES_APP_LIST_MISSING: build the app first (cd app && pnpm build), which writes dist/licenses.json");
  const carried = fileURLToPath(new URL("../local/carried-python/arm64/", import.meta.url));
  if (!existsSync(`${carried}packages`)) throw new Error("LICENSES_PYTHON_MISSING: build the Mac App Store copy's Python first (cd app && pnpm exec node scripts/carried-python.ts arm64)");
  const notices = JSON.parse(readFileSync(listFile, "utf8")) as AppNotices;
  const interpreter = interpreterNotice(`${carried}python/bin/python3.12`);
  return {
    // The site's own bundle lists @hubnx/web-parts too, at the same pin, so the app's entry is left out here: once is enough.
    first: notices.packages.filter((item) => item.name !== "@hubnx/web-parts").map((item) => ({ name: `${item.name} ${item.version}`, license: item.license, ...(item.source ? { source: item.source } : {}), text: item.notices.join("\n\n") })),
    extras: [...notices.extras, ...(interpreter ? [interpreter] : []), ...pythonNotices(`${carried}packages`, notices.missingPython)],
    chromium: readFileSync(`${app}node_modules/electron/dist/LICENSES.chromium.html`, "utf8"),
  };
}

function chromiumNoticesPage(chromium: string): Plugin {
  return {
    name: "music-chromium-notices",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "licenses/chromium.html", source: chromium });
    },
  };
}

// The list needs the app built and the Mac App Store copy's Python (1.6 GB, built on a Mac), so only a build of the
// site reads it: its tests and dev server then run in a fresh clone (the public repo's rehearsal, 2026-11-30).
export default defineConfig(({ command }) => {
  const licenses = command === "build" ? appLicenses() : null;
  return {
    plugins: [prerender(), ...(licenses ? [licensesPage({ siteUrl: SITE_URL, first: licenses.first, extras: licenses.extras }), chromiumNoticesPage(licenses.chromium)] : [])],
    build: {
      rolldownOptions: {
        input: {
          home: page("./index.html"),
          about: page("./about/index.html"),
          sunoAlternative: page("./suno-alternative/index.html"),
          feedback: page("./feedback/index.html"),
          privacy: page("./privacy/index.html"),
          terms: page("./terms/index.html"),
          licenses: page("./licenses/index.html"),
          notFound: page("./404.html"), // CloudFront shows it for any missing address (the site's hosting)
          // The guide's pages, written by `pnpm guide` from Hub Nexus's feed: /guide/ and /guide/<slug>/.
          ...Object.fromEntries(GUIDE_PATHS.map((guidePath) => [`guide${guidePath.slice("/guide".length).replaceAll("/", "-")}`, page(`.${guidePath}index.html`)])),
        },
      },
    },
  };
});
