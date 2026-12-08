/**
 * What the in-app open-source licenses view shows (src/licenses-view.ts; Settings › About › Licenses, and Help ›
 * Open-source Licenses on the Mac), offline, in every copy: the app's own list, made at build time
 * (scripts/app-notices.ts), and the Python packages the engine runs on, read from their own files on this computer
 * (carried by the Mac App Store copy, installed by setup in the others). Chromium's notices are too long for the list;
 * they ship whole beside the app, and the view opens that file.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { app, shell } from "electron";
import { renderLicenses } from "../scripts/licenses/licenses.ts";
import type { AppNotices } from "../scripts/app-notices.ts";
import type { LicensesShown } from "../src/shared/app-api.ts";
import type { Paths } from "./paths.ts";
import { interpreterNotice, pythonNotices, sitePackagesOf } from "./python-notices.ts";

/** The source links the view was given: the only addresses openSource opens, so the window can't open others. */
const shownSources = new Set<string>();

export function licensesShown(paths: Paths, installedPython: string | null): LicensesShown {
  const dist = path.join(app.getAppPath(), "dist");
  const notices = JSON.parse(readFileSync(path.join(dist, "licenses.json"), "utf8")) as AppNotices;
  const builtIn = readFileSync(path.join(dist, "licenses-list.html"), "utf8");
  const python = paths.carried?.python ?? installedPython;
  const sitePackages = paths.carried?.packages ?? (installedPython ? sitePackagesOf(installedPython) : null);
  const packages = sitePackages ? pythonNotices(sitePackages, notices.missingPython) : [];
  const interpreter = python ? interpreterNotice(python) : null;
  const pythonList = packages.length ? renderLicenses([], [...(interpreter ? [interpreter] : []), ...packages]) : null;
  shownSources.clear();
  for (const html of [builtIn, pythonList ?? ""]) for (const match of html.matchAll(/<a href="([^"]+)">/g)) shownSources.add(unescaped(match[1]!));
  return {
    builtIn,
    python: pythonList ? { from: paths.carried ? "carried" : "setup", html: pythonList } : null,
    chromium: chromiumNotices() !== null,
  };
}

/** A list's "Source code" link, opened in the browser: only one the view was given, and only on the web. */
export async function openSource(url: string): Promise<void> {
  if (!shownSources.has(url) || !/^https?:\/\//.test(url)) throw new Error("license_source_not_shown");
  await shell.openExternal(url);
}

/** Chromium's notices, as Electron ships them beside the app: in Resources on a Mac, beside the program elsewhere,
 * and in Electron's own folder when run from the repo. */
export function chromiumNotices(): string | null {
  const name = "LICENSES.chromium.html";
  const folders = [process.resourcesPath, path.dirname(process.execPath), path.join(app.getAppPath(), "node_modules", "electron", "dist")];
  return folders.map((folder) => path.join(folder, name)).find((file) => existsSync(file)) ?? null;
}

export async function openChromiumNotices(): Promise<void> {
  const file = chromiumNotices();
  if (!file) throw new Error("chromium_notices_missing");
  const failure = await shell.openPath(file);
  if (failure) throw new Error(`chromium_notices_not_opened: ${failure}`);
}

function unescaped(html: string): string {
  return html.replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
}
