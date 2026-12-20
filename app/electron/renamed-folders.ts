import { existsSync, renameSync } from "node:fs";
import path from "node:path";
import { FORMER_NAMES } from "../src/shared/app-api.ts";
import { logError } from "./app-log.ts";

/** Copies from before 0.1.45 may still have songs under an earlier name in Music.
 * Song Maker's app data belonged only to test installs and stays where it is. */
export function moveDefaultSongs(music: string, defaultSongs: string): string | null {
  for (const name of FORMER_NAMES) {
    const from = path.join(music, name);
    if (!existsSync(from)) continue;
    if (existsSync(defaultSongs)) return null;
    try {
      renameSync(from, defaultSongs);
      return from;
    } catch (error) {
      logError("renamed_folder_not_moved", from, error);
    }
  }
  return null;
}
