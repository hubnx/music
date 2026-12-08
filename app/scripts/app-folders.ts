/**
 * What a packaged app leaves on this computer: its data in Electron's folder for it, or on Linux in the
 * data folder (electron/paths.ts); its updater's downloads on a Mac and Linux; and, on a Mac, macOS's
 * records of it. The package checks clear them before they open the app (check-package.ts;
 * check-update.ts and check-appimage-update.ts after too), never a real setup, whose models took an
 * 8–12 GB download.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { linuxDataFolder } from "../electron/linux-data-folder.ts";
import { APP_ID, DATA_FOLDER_NAME } from "../src/shared/app-api.ts";
import { appFolder } from "./start.ts";

export const appData = process.platform === "darwin"
  ? path.join(homedir(), "Library", "Application Support", DATA_FOLDER_NAME)
  : process.platform === "linux" ? linuxDataFolder(DATA_FOLDER_NAME) : path.join(process.env.APPDATA ?? "", DATA_FOLDER_NAME);

export async function clearAppTraces(): Promise<void> {
  if (existsSync(path.join(appData, "models"))) throw new Error(`${appData} holds a real setup; not clearing it`);
  await rm(appData, { recursive: true, force: true });
  // electron-builder names electron-updater's folder after the package; Squirrel, which installs, uses the id.
  const packageName = (JSON.parse(readFileSync(path.join(appFolder, "package.json"), "utf8")) as { name: string }).name;
  if (process.platform === "linux") {
    // The updater's downloads, which check-appimage-update.ts clears between its two runs on one machine.
    await rm(path.join(process.env.XDG_CACHE_HOME || path.join(homedir(), ".cache"), `${packageName}-updater`), { recursive: true, force: true });
    return;
  }
  if (process.platform !== "darwin") return; // Windows: GitHub's machines are thrown away after a run
  const library = path.join(homedir(), "Library");
  const records = [["Caches", APP_ID], ["Caches", `${APP_ID}.ShipIt`], ["Caches", `${packageName}-updater`],
    ["HTTPStorages", APP_ID], ["Saved Application State", `${APP_ID}.savedState`]];
  for (const record of records) await rm(path.join(library, ...record), { recursive: true, force: true });
  // Its preferences go through macOS's own service, which would write back a file removed under it;
  // emptied there first, the empty file it keeps can go.
  try {
    execFileSync("defaults", ["delete", APP_ID], { stdio: "ignore" });
  } catch {
    // none kept: `defaults` fails when there's nothing to delete
  }
  await rm(path.join(library, "Preferences", `${APP_ID}.plist`), { force: true });
  // Squirrel's installer runs as a job of this user's, which stays listed once it has run.
  try {
    execFileSync("launchctl", ["remove", `${APP_ID}.ShipIt`], { stdio: "ignore" });
  } catch {
    // none listed
  }
}
