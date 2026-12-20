/**
 * The one list of open-source notices for everything the app ships, made at the end of `pnpm build` from the shipped
 * files, as every Hub Nexus app's site and app carry them (decided 2026-11-19 and 11-20):
 * - the packages the window, main process and preload builds read (notices-collector.ts), the packages electron-builder
 *   packs (package.json's dependencies, with theirs), and LAME's own file;
 * - Electron, Chromium's notices (too long to inline: they ship whole as LICENSES.chromium.html), uv, ACE-Step's code;
 * - the models and data setup downloads or the app carries: ACE-Step's models, Whisper's weights, the word lists;
 * - the license texts of the Python packages whose wheels carry none (build-resources/notices/python/).
 * Written to dist/licenses.json (read by electron/licenses.ts and the website's /licenses/ page) and
 * dist/licenses-list.html (the in-app view's list). A package under a copyleft license with no decision below stops
 * the build, so a new one is never shipped unseen (the store copies' rule, docs/features/distribution.md).
 *
 *   node scripts/app-notices.ts   (after the three Vite builds; `pnpm build` runs it)
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtraNotice, ShippedPackage } from "@hubnx/web-parts/licenses";
import { runnerImport } from "vite";
import type { MissingNotices } from "../electron/python-notices.ts";

// Node won't strip types from TypeScript in node_modules. Use Vite's runner as the build configs do.
type Licenses = typeof import("@hubnx/web-parts/licenses");
const { module: { refuseCopyleft, renderLicenses, shippedPackages } } = await runnerImport<Licenses>("@hubnx/web-parts/licenses");

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const notices = path.join(app, "build-resources", "notices");
const read = (...parts: string[]) => readFileSync(path.join(...parts), "utf8");

/** Why each package that isn't permissive may still ship (@hubnx/web-parts/licenses › refuseCopyleft): written decisions only. */
const DECISIONS = {
  mediabunny: "MPL-2.0, which applies file by file: its files ship unchanged inside the window's bundle (docs/features/distribution.md › Licenses it carries)",
  "@breezystack/lamejs": "LGPL-3.0: LAME ships as its own unchanged file, loaded at run time, so it can be replaced (vite.config.ts › lameAsItsOwnFile)",
};

/** The Python packages whose wheels carry no license file or name no license, with their source's own (fetched 2026-11-20). */
const MISSING_PYTHON: Record<string, { license: string; source: string }> = {
  ffmpy: { license: "MIT", source: "https://github.com/Ch00k/ffmpy" },
  gradio_client: { license: "Apache-2.0", source: "https://github.com/gradio-app/gradio" },
  loguru: { license: "MIT", source: "https://github.com/Delgan/loguru" },
  "mlx-whisper": { license: "MIT", source: "https://github.com/ml-explore/mlx-examples" },
  sentencepiece: { license: "Apache-2.0", source: "https://github.com/google/sentencepiece" },
  "tensorboard-data-server": { license: "Apache-2.0", source: "https://github.com/tensorflow/tensorboard" },
  tokenizers: { license: "Apache-2.0", source: "https://github.com/huggingface/tokenizers" },
  // Its wheel carries its license file but its metadata names no license.
  torchao: { license: "BSD-3-Clause", source: "https://github.com/pytorch/ao" },
};

/** Notices for npm packages that ship none, found at their source (build-resources/notices/npm/, each saying where). */
const NPM_AT_SOURCE = { "lazy-val": readFileSync(path.join(notices, "npm", "lazy-val.txt"), "utf8") };

export interface AppNotices {
  packages: ShippedPackage[];
  extras: ExtraNotice[];
  missingPython: MissingNotices;
}

function merged(lists: ShippedPackage[][]): ShippedPackage[] {
  const byKey = new Map<string, ShippedPackage>();
  for (const item of lists.flat()) byKey.set(`${item.name}@${item.version}`, item);
  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

export function appNotices(): AppNotices {
  const folder = path.join(app, "dist", "notices");
  const builds = ["window", "main", "preload"];
  for (const build of builds) {
    if (!existsSync(path.join(folder, `${build}.json`))) throw new Error(`APP_NOTICES_MISSING: no dist/notices/${build}.json; run the whole of pnpm build`);
  }
  // LAME's file is copied beside the window's, never imported (vite.config.ts), and the main process's build leaves its
  // packages to electron-builder, which packs package.json's dependencies whole: both are listed from their folders,
  // each with what it depends on.
  const dependencies = Object.keys((JSON.parse(read(app, "package.json")) as { dependencies: Record<string, string> }).dependencies);
  const installed = shippedPackages(["@breezystack/lamejs", ...dependencies].map((name) => path.join(app, "node_modules", name, "package.json")),
    { atSource: NPM_AT_SOURCE });
  const packages = merged([...builds.map((build) => JSON.parse(read(folder, `${build}.json`)) as ShippedPackage[]), installed]);
  refuseCopyleft(packages, DECISIONS);
  const electron = path.join(app, "node_modules", "electron");
  const electronVersion = (JSON.parse(read(electron, "package.json")) as { version: string }).version;
  const uvVersion = read(app, "..", "engine", "uv-version.txt").trim();
  const aceStepCommit = (JSON.parse(read(app, "..", "engine", "ace-step.json")) as { commit: string }).commit;
  const aceStep = read(notices, "ace-step", "LICENSE");
  const extras: ExtraNotice[] = [
    // The package's own LICENSE, the same text as its program's: a build machine may never download the program (dist/).
    { name: `Electron ${electronVersion}`, license: "MIT", source: "https://github.com/electron/electron", text: read(electron, "LICENSE") },
    { name: `Chromium, inside Electron ${electronVersion}`, license: "BSD-3-Clause and others", source: "https://www.chromium.org",
      text: "Chromium's notices list hundreds of components, each with its license. They are too long for this list, so they ship whole with every copy of the app, as LICENSES.chromium.html beside it, and are on music.hubnx.com/licenses/chromium.html." },
    { name: `uv ${uvVersion}`, license: "MIT OR Apache-2.0", source: "https://github.com/astral-sh/uv",
      text: `${read(notices, "uv", "LICENSE-MIT")}\n\n${read(notices, "uv", "LICENSE-APACHE")}` },
    { name: `ACE-Step 1.5, its code (commit ${aceStepCommit.slice(0, 7)})`, license: "MIT", source: "https://github.com/ACE-Music/ACE-Step-1.5", text: aceStep },
    { name: "ACE-Step 1.5's models, downloaded at setup", license: "MIT", source: "https://huggingface.co/ACE-Music/Ace-Step1.5",
      text: `The music model (ACE-Music/Ace-Step1.5) and the text model (ACE-Music/acestep-5Hz-lm-0.6B), from Hugging Face, are under ACE-Step's MIT license:\n\n${aceStep}` },
    { name: "Whisper large-v3-turbo, downloaded at setup", license: "MIT", source: "https://github.com/openai/whisper",
      text: `OpenAI's speech recognizer weights, as OpenAI publishes them for NVIDIA cards and as mlx-community converted them for Apple chips, under OpenAI's MIT license:\n\n${read(notices, "whisper", "LICENSE")}` },
    { name: "The lyrics filter's word lists", license: "CC-BY-4.0", source: "https://github.com/LDNOOBW/List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words",
      text: "From the List of Dirty, Naughty, Obscene, and Otherwise Bad Words (https://github.com/LDNOOBW/List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words), first published by Shutterstock, under the Creative Commons Attribution 4.0 International License (https://creativecommons.org/licenses/by/4.0/). Changed: words with everyday meanings were taken out, and a few were added." },
  ];
  const missingPython = Object.fromEntries(Object.entries(MISSING_PYTHON)
    .map(([name, known]) => [name.toLowerCase(), { ...known, text: read(notices, "python", `${name}.txt`) }]));
  return { packages, extras, missingPython };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = appNotices();
  const dist = path.join(app, "dist");
  writeFileSync(path.join(dist, "licenses.json"), JSON.stringify(found));
  writeFileSync(path.join(dist, "licenses-list.html"), renderLicenses(found.packages, found.extras));
  const python = readdirSync(path.join(notices, "python")).length;
  console.log(`licenses: ${found.packages.length} packages, ${found.extras.length} other notices, ${python} Python license texts → dist/licenses.json, dist/licenses-list.html`);
}
