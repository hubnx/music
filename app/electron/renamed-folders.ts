/**
 * Folders named after an earlier name of the app move to the new one on the first open after a rename, so the
 * downloads and songs stay: Song Maker's data folder to Songbrew's (2026-11-04, test
 * installs only), and the default songs folder, Music › Songbrew or Music › Song Maker, to Music › hubnx Music
 * (0.1.45). electron/paths.ts says what moves.
 */
import { existsSync, renameSync } from "node:fs";
import { logError } from "./app-log.ts";

/** Moves each folder to its new name, once, and never over a folder already there; says which ones moved. */
export function moveRenamedFolders(moves: { from: string; to: string }[]): { from: string; to: string }[] {
  const moved: { from: string; to: string }[] = [];
  for (const move of moves) {
    if (!existsSync(move.from) || existsSync(move.to)) continue;
    try {
      renameSync(move.from, move.to);
      moved.push(move);
    } catch (error) {
      logError("renamed_folder_not_moved", move.from, error); // the app still works: setup downloads again, songs stay put
    }
  }
  return moved;
}
