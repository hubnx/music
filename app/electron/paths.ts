/**
 * Where everything lives. Packaged, the person's own folders; run from the repo, music/local, which
 * git ignores, so a dev run never touches them.
 */
import { app } from "electron";
import { realpathSync } from "node:fs";
import path from "node:path";
import { ACE_STEP_ARCHIVE, APP_NAME, DATA_FOLDER_NAME, FORMER_NAMES } from "../src/shared/app-api.ts";
import { linuxDataFolder } from "./linux-data-folder.ts";
import { microsoftStoreDataFolder } from "./microsoft-store.ts";
import { moveRenamedFolders } from "./renamed-folders.ts";

export interface Paths {
  data: string; // the big files: Python, ACE-Step and the models
  models: string;
  defaultSongs: string;
  settings: string;
  installRecord: string; // written once install.py succeeds
  logs: string;
  engineSource: string; // music_engine and install.py
  aceStepCode: string; // the archive install.py unpacks (engine/fetch_ace_step.py)
  uv: string;
  /** The Mac App Store's copy carries its Python, its packages and ACE-Step's code unpacked (scripts/carried-python.ts),
   * as Apple refuses an app that downloads code (2.4.5(iv), 2.5.2): its setup checks the computer and downloads only
   * the models. Null elsewhere, where setup installs them with uv. */
  carried: { python: string; packages: string; aceStep: string } | null;
  /** The stand-in ACE-Step (engine/tests/stand_in): run from the repo on a computer that can't run
   * the real one, as this Intel Mac. MUSIC_REAL_ENGINE=1 turns it off. */
  standInEngine: boolean;
  /** The default songs folder an earlier name gave (Music › Songbrew) moved to Music › APP_NAME at this start. */
  songsFolderMovedFrom: string | null;
}

/** Call before the app is ready: it also moves Electron's own files. */
export function resolvePaths(): Paths {
  app.setName(APP_NAME);
  if (app.isPackaged) {
    const appData = app.getPath("appData");
    // In Apple's sandbox, Electron's Music folder is the container's link to it (~/Library/Containers/…/Data/Music):
    // songs written there land in the person's own Music folder, but Settings and Show in Finder then named the
    // hidden container, and App Review rejected 0.1.36 for keeping user files there (2.4.5(i), 2026-12-02). The
    // real folder is what the Music-folder entitlement opens.
    const music = process.mas ? realpathSync(app.getPath("music")) : app.getPath("music");
    const defaultSongs = path.join(music, APP_NAME);
    const moved = moveRenamedFolders([
      { from: path.join(appData, "Song Maker"), to: path.join(appData, DATA_FOLDER_NAME) },
      ...FORMER_NAMES.map((name) => ({ from: path.join(music, name), to: defaultSongs })),
    ]);
    // Electron's own files stay beside the data, under the name they had: app.setName would move them. The Store's
    // copy keeps both in its package's own folder, as Windows redirects its AppData (microsoft-store.ts says why);
    // a copy from before keeps its unfinished setup in the redirected folder, which Windows removes with the app.
    app.setPath("userData", process.windowsStore ? microsoftStoreDataFolder(localAppData(), DATA_FOLDER_NAME) : path.join(appData, DATA_FOLDER_NAME));
    const data = process.platform === "linux" ? linuxDataFolder(DATA_FOLDER_NAME) : app.getPath("userData");
    const resources = process.resourcesPath;
    return withData(data, {
      defaultSongs,
      songsFolderMovedFrom: moved.find((move) => move.to === defaultSongs)?.from ?? null,
      engineSource: path.join(resources, "engine"),
      aceStepCode: path.join(resources, "engine", ACE_STEP_ARCHIVE),
      uv: path.join(resources, "bin", process.platform === "win32" ? "uv.exe" : "uv"),
      // Where scripts/package.ts puts them in the store's build.
      carried: process.mas ? { python: path.join(resources, "python", "bin", "python3.12"), packages: path.join(resources, "python-packages"),
        aceStep: path.join(resources, "engine", "ace-step") } : null,
      standInEngine: false,
    });
  }
  const music = path.resolve(app.getAppPath(), "..");
  const local = path.join(music, "local");
  const data = path.join(local, "app-data");
  app.setPath("userData", data);
  return withData(data, {
    defaultSongs: path.join(local, "app-songs"),
    engineSource: path.join(music, "engine"),
    aceStepCode: path.join(local, "ace-step", ACE_STEP_ARCHIVE), // python3 engine/fetch_ace_step.py local/ace-step
    uv: path.join(local, "tools", "uv"),
    carried: null,
    standInEngine: process.env.MUSIC_REAL_ENGINE !== "1",
    songsFolderMovedFrom: null,
  });
}

function localAppData(): string {
  const folder = process.env.LOCALAPPDATA;
  if (!folder) throw new Error("STORE_DATA_FOLDER_UNKNOWN: Windows set no LOCALAPPDATA");
  return folder;
}

function withData(data: string, rest: Pick<Paths, "defaultSongs" | "engineSource" | "aceStepCode" | "uv" | "carried" | "standInEngine" | "songsFolderMovedFrom">): Paths {
  return {
    data,
    models: path.join(data, "models"),
    settings: path.join(data, "settings.json"),
    installRecord: path.join(data, "engine.json"),
    logs: path.join(data, "logs"),
    ...rest,
  };
}
