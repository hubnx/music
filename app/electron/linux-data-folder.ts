/**
 * Where a packaged copy keeps its big files (Python, ACE-Step, the models), its settings and its logs on
 * Linux: the data folder freedesktop.org names (~/.local/share), not ~/.config, where Electron keeps its
 * own and which people back up and sync. electron/paths.ts uses it, and scripts/app-folders.ts, which
 * clears it before a package check.
 */
import { homedir } from "node:os";
import path from "node:path";

export function linuxDataFolder(appName: string): string {
  return path.join(process.env.XDG_DATA_HOME || path.join(homedir(), ".local", "share"), appName);
}
