/**
 * A Mac copy that can't replace itself, opened inside its disk image or moved aside by macOS, never
 * updates (updates.ts only tells it where to get each new version), so it offers once to move itself
 * to Applications, where it does (a laptop test, 2026-11-04: the copy ran from its disk
 * image). Electron moves it, quits and opens it from there; the songs and the setup stay where they are.
 * Resolves true when the app is moving, so nothing else starts in the copy that's about to quit.
 */
import { app, dialog, type BrowserWindow } from "electron";
import { APP_NAME } from "../src/shared/app-api.ts";
import { canReplaceItself } from "./updates.ts";
import { logError } from "./app-log.ts";

export async function offerApplicationsFolder(window: BrowserWindow, declined: boolean, decline: () => Promise<void>): Promise<boolean> {
  // Already in Applications but not its user's to change (a standard account): moving can't help.
  if (process.platform !== "darwin" || !app.isPackaged || process.mas || declined || canReplaceItself() || app.isInApplicationsFolder()) return false;
  const { response, checkboxChecked } = await dialog.showMessageBox(window, {
    type: "question",
    message: `Move ${APP_NAME} to Applications?`,
    detail: `It's running from where it can't update itself. From your Applications folder, it keeps itself up to date.`,
    buttons: ["Move to Applications", "Not now"],
    defaultId: 0,
    cancelId: 1,
    checkboxLabel: "Don't ask again",
  });
  if (response === 0) {
    try {
      return app.moveToApplicationsFolder();
    } catch (error) {
      logError("move_to_applications_failed", error); // it runs on where it is, and says so at the next version
    }
  } else if (checkboxChecked) {
    await decline();
  }
  return false;
}
