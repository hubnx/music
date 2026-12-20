/**
 * The downloads the home page offers, from the packages in music/local/release
 * (`cd app && pnpm build && pnpm package mac-arm64`, then `win-x64` and `linux-x64`), which the site's release uploads
 * beside the pages under /download/, with the files installed copies update from
 * (app/scripts/release-files.ts). Read at build time: a missing package stops the build, so the site
 * never links a file it doesn't carry. Run directly, it prints the downloads' paths, which
 * the release's live check compares byte for byte with what the site serves.
 */
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LINUX_DEB, RELEASE_FILES } from "../../app/scripts/release-files.ts";
import { MEMORY_GIGABYTES, WEBSITE_PAGES } from "../../app/src/shared/app-api.ts";
import { MICROSOFT_STORE_LIVE, MICROSOFT_STORE_URL, STORE_LEADS_WINDOWS } from "./site.ts";

// The computer's own memory, as the app's setup screen says it (app-api.ts › MEMORY_GIGABYTES).
const MEMORY_NEED = `${MEMORY_GIGABYTES.needed} GB of memory (${MEMORY_GIGABYTES.recommended} GB or more recommended)`;

const music = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const version: string = JSON.parse(readFileSync(path.join(music, "app", "package.json"), "utf8")).version;

// Speed: Make song to a song that plays, on an L4 limited to 8 GB (about an RTX 3080's speed): a median of about 40 s,
// 35–51 s typically, over the 0.1.44 gate's 20 songs (docs/features/making-songs.md › Speed). Bigger cards are quicker
// (16 GB: 22–35 s to the song heard, playable sooner). The earlier 15–30 s was a 24 GB card's, warm, and never an 8 GB
// card's. "Most cards": the minimum, an RTX 30-series card with 8 GB, includes slower ones (3050, 3060) than the L4.
// Said for a 2-to-3-minute song, as the stores' listings say it: a 4-minute song takes a
// little longer. The Mac's was measured on an M3 Pro (0.1.7), its lyric timing included.
const NVIDIA_SPEED = "Under a minute for a 2-to-3-minute song on most cards (about 40 seconds on a fast 8 GB card; measured on rented NVIDIA cards)";
// Free space: what setup leaves on disk, with room to spare. Windows: about 15 GB (18.5 GB measured on
// 2026-11-03, less the 3.8 GB text model left out since); Linux's packages are 0.8 GB bigger. The Mac's
// isn't measured yet; its packages are smaller than NVIDIA's.
interface Download {
  target: "mac-arm64" | "win-x64" | "linux-x64";
  system: "mac" | "windows" | "linux"; // what home.ts marks for the visitor's computer
  title: string;
  needs: string[];
  speed: string;
  button: string;
  also?: { file: (version: string) => string; label: string }; // a second way to get it, linked under the button
  firstOpen: string;
  // Its store's copy, once the listing is live: the button, the file linked under it (distribution.md › Decided).
  store?: { url: string; button: string; firstOpen: string };
  // A store's copy linked under the button while the file leads: the Mac App Store's lags the file by Apple's review.
  storeLink?: { url: string; label: string };
}

const DOWNLOADS: Download[] = [
  {
    target: "mac-arm64",
    system: "mac",
    title: "Mac",
    needs: ["An Apple chip (M1 or later)", "macOS 14 or later", "16 GB of memory", "20 GB of free space"],
    // Measured on an M3 Pro, 2026-11-04: 73 and 77 s for a 2:51 song on 0.1.7, about 20 s of it the lyric timing,
    // which later versions do after the song comes back. No Apple chip has
    // measured since, so "about a minute", as the stores say (fact-checked 2026-11-13).
    speed: "About a minute for a 3-minute song on an M3 Pro; earlier chips take longer",
    button: "Download for Mac",
    storeLink: { url: WEBSITE_PAGES.macAppStore, label: "or get it from the Mac App Store" },
    firstOpen: "Signed by Hub Nexus and checked by Apple for malware, so it opens like any other app.",
  },
  {
    target: "win-x64",
    system: "windows",
    title: "Windows",
    needs: ["An NVIDIA RTX 30 series graphics card or newer, with 8 GB of its own memory", "Windows 10 or 11, 64-bit", MEMORY_NEED, "20 GB of free space"],
    speed: NVIDIA_SPEED,
    button: "Download for Windows",
    firstOpen: "If Windows says it protected your PC, choose More info, then Run anyway.",
    // The Store signs its copy, so it opens with no SmartScreen warning, and updates it.
    ...(MICROSOFT_STORE_LIVE ? { store: { url: MICROSOFT_STORE_URL, button: "Get it from the Microsoft Store",
      firstOpen: "The Store's copy opens with no warning and updates itself. With the installer, if Windows says it protected your PC, choose More info, then Run anyway." } } : {}),
  },
  {
    target: "linux-x64",
    system: "linux",
    title: "Linux",
    needs: ["An NVIDIA RTX 30 series graphics card or newer, with 8 GB of its own memory", "NVIDIA's driver, version 570 or later",
      "Ubuntu 22.04 or later, or another 64-bit Linux as recent", MEMORY_NEED, "20 GB of free space"],
    // The rented cards of the speed check run Linux.
    speed: NVIDIA_SPEED,
    button: "Download for Linux",
    // The AppImage runs on any Linux and updates itself; the .deb installs as Ubuntu's and Debian's other apps do.
    also: { file: LINUX_DEB, label: "or the .deb, for Ubuntu and Debian" },
    firstOpen: "Allow the AppImage to run as a program, in its Properties, then open it.",
  },
];

const release = (target: Download["target"], name: string) => path.join(music, "local", "release", target, name);

/** Every file the downloads link, which the release's live check compares with what the site serves. */
export function releaseFiles(): string[] {
  return DOWNLOADS.flatMap((download) => [release(download.target, RELEASE_FILES[download.target](version)),
    ...(download.also ? [release(download.target, download.also.file(version))] : [])]);
}

const megabytes = (file: string) => Math.round(statSync(file).size / 1_000_000);

export function renderDownloads(): string {
  return DOWNLOADS.map((download) => {
    const file = release(download.target, RELEASE_FILES[download.target](version));
    const needs = download.needs.map((need) => `<li>${need}</li>`).join("");
    const also = download.also ? release(download.target, download.also.file(version)) : null;
    const alsoLink = (also ? ` · <a href="/download/${path.basename(also)}" download>${download.also!.label}</a> (${megabytes(also)} MB)` : "")
      + (download.storeLink ? ` · <a href="${download.storeLink.url}">${download.storeLink.label}</a>` : "");
    const fileHref = `/download/${path.basename(file)}`;
    const { store } = download;
    const storeFirst = store !== undefined && STORE_LEADS_WINDOWS;
    // A store's copy may lag the file by its review's days, so the version is the file's alone.
    const button = storeFirst ? `<a class="button" href="${store.url}">${store.button}</a>` : `<a class="button" href="${fileHref}" download>${download.button}</a>`;
    // Off means the Store's copy has a fault the installer doesn't (site.ts › STORE_LEADS_WINDOWS), so it isn't offered at all.
    const fileLine = storeFirst ? `Or <a href="${fileHref}" download>the installer</a>, version ${version} (${megabytes(file)} MB)${alsoLink}` : `Version ${version} · ${megabytes(file)} MB${alsoLink}`;
    return `<section class="card download" data-system="${download.system}">
          <h3>${download.title}<span class="yours" hidden>For this computer</span></h3>
          ${button}
          <div class="download-details">
            <p class="file">${fileLine}</p>
            <ul class="needs">${needs}</ul>
            <p class="speed">${download.speed}</p>
            <p class="first-open">${storeFirst ? store.firstOpen : download.firstOpen}</p>
          </div>
        </section>`;
  }).join("\n        ");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(releaseFiles().join("\n"));
