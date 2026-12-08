/**
 * The menu bar, in place of Electron's own (whose Help menu links to Electron, and whose View menu
 * reloads the window). On the Mac: the app menu, whose About box names the maker and, for a copy that
 * updates itself, *Check for Updates…* under it, where Mac apps keep it; File, for Cmd+W; Edit, without
 * which copy and paste don't work in the text boxes; Window; Help, with the open-source licenses. On Windows and
 * Linux: no menu bar, so Settings › About opens the licenses there.
 */
import { app, Menu } from "electron";

// The menu's words of ours; the rest are macOS's own, in the person's language. The window's words are
// src/words.ts, which runs only in the window.
const CHECK_FOR_UPDATES = "Check for Updates…";
const LICENSES = "Open-source Licenses"; // every Hub Nexus app carries Help › Open-source licenses

/** `checkForUpdates`: what the menu's *Check for Updates…* does, or null for a copy that leaves updating to its
 * store (Apple's 2.4.5(vii): updates through the Mac App Store only). */
export function setMenu(checkForUpdates: (() => void) | null, showLicenses: () => void): void {
  if (process.platform !== "darwin") {
    Menu.setApplicationMenu(null);
    return;
  }
  const appMenu: Electron.MenuItemConstructorOptions = checkForUpdates
    ? { label: app.name, submenu: [
      { role: "about" }, { label: CHECK_FOR_UPDATES, click: checkForUpdates }, { type: "separator" },
      { role: "services" }, { type: "separator" },
      { role: "hide" }, { role: "hideOthers" }, { role: "unhide" }, { type: "separator" },
      { role: "quit" },
    ] }
    : { role: "appMenu" };
  const helpMenu: Electron.MenuItemConstructorOptions = { role: "help", submenu: [{ label: LICENSES, click: showLicenses }] };
  Menu.setApplicationMenu(Menu.buildFromTemplate([appMenu, { role: "fileMenu" }, { role: "editMenu" }, { role: "windowMenu" }, helpMenu]));
}
