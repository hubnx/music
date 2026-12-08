/**
 * Send to your phone in the main process: the window's messages for it (app-api.ts › MusicApi, phone*), one sharing
 * session at a time (phone-server.ts), and the files a phone asks for, which the window makes as Save as MP3 and Save
 * as video do. main.ts's one door to it is handlePhone(); its stop() is called when the window closes and when the
 * songs folder changes.
 */
import { app, ipcMain, type BrowserWindow } from "electron";
import { randomUUID } from "node:crypto";
import { networkInterfaces } from "node:os";
import path from "node:path";
import { CHANNELS, type PhoneCounts, type PhoneFileAsked, type PhoneFileKind, type PhoneState } from "../src/shared/app-api.ts";
import { errorName, logError } from "./app-log.ts";
import type { Library } from "./library.ts";
import { phoneNetworks } from "./phone-networks.ts";
import { phonePage, PhoneServer } from "./phone-server.ts";

interface Asked {
  resolve: (bytes: Uint8Array) => void;
  reject: (error: Error) => void;
  progress: (fraction: number) => void;
}

export function handlePhone(options: { window: () => BrowserWindow | null; library: () => Library; count: (change: Partial<PhoneCounts>) => Promise<void> }): { stop: () => void } {
  let server: PhoneServer | null = null;
  let last: PhoneState = { state: "off", ended: null };
  const asked = new Map<string, Asked>();
  // One start at a time: two quick presses made two servers, the first one out of Stop's reach (review, 2026-11-17).
  let starting: Promise<unknown> = Promise.resolve();
  // A count that can't be written is logged, never an unhandled rejection.
  const count = (change: Partial<PhoneCounts>) => void options.count(change).catch((error: unknown) => logError("phone_count_failed", errorName(error)));

  /** What the current server says; a server already replaced or stopped says nothing more. */
  const changedBy = (from: PhoneServer) => (state: PhoneState) => {
    if (server === from) changed(state);
  };
  const changed = (state: PhoneState) => {
    last = state;
    if (state.state === "off") {
      server = null;
      // Whatever the window was making for a phone is no longer wanted: it stops its own on this state.
      for (const waiting of asked.values()) waiting.reject(new Error("phone_sharing_stopped"));
      asked.clear();
    }
    options.window()?.webContents.send(CHANNELS.phoneChanged, state);
  };

  /** A file made by the window, which says how far along it is and sends it back (preload.ts › onPhoneFileAsked). */
  const makeFile = (songId: string, kind: PhoneFileKind, progress: (fraction: number) => void) => new Promise<Uint8Array>((resolve, reject) => {
    const window = options.window();
    if (!window) return reject(new Error("no_window"));
    const request: PhoneFileAsked = { job: randomUUID(), songId, kind };
    asked.set(request.job, { resolve, reject, progress });
    window.webContents.send(CHANNELS.phoneFileAsked, request);
  });

  ipcMain.handle(CHANNELS.phoneNetworks, () => phoneNetworks(networkInterfaces()));
  ipcMain.handle(CHANNELS.phoneState, () => last);
  const start = async (address: unknown, songId: unknown): Promise<PhoneState> => {
    // Only one of this computer's home-network addresses, whatever the window sends (the design: never every address).
    const network = phoneNetworks(networkInterfaces()).networks.find((one) => one.address === address);
    if (!network) throw new Error("phone_network_gone");
    const opening = typeof songId === "string" ? songId : null;
    count({ sessions: 1 });
    if (server && last.state === "open" && last.address === network.address) return server.anotherKey(opening);
    server?.stop("stopped");
    const library = options.library();
    const page = await phonePage(path.join(app.getAppPath(), "dist", "renderer"));
    const opened: PhoneServer = new PhoneServer({
      address: network.address,
      songs: () => library.list(),
      songFile: (id) => library.songFile(id),
      folder: () => library.folder,
      page,
      makeFile,
      onChange: (state) => changedBy(opened)(state),
      onCount: (event) => count({ [event]: 1 }),
    });
    server = opened;
    try {
      return await opened.start(opening);
    } catch (error) {
      logError("phone_server_start_failed", errorName(error));
      server = null;
      changed({ state: "off", ended: "failed" });
      return last;
    }
  };
  ipcMain.handle(CHANNELS.phoneStart, (_event, address: unknown, songId: unknown): Promise<PhoneState> => {
    const started = starting.then(() => start(address, songId));
    starting = started.catch(() => undefined);
    return started;
  });
  ipcMain.handle(CHANNELS.phoneAnotherPhone, (_event, songId: unknown): PhoneState => {
    if (!server) return last;
    count({ sessions: 1 });
    return server.anotherKey(typeof songId === "string" ? songId : null);
  });
  ipcMain.handle(CHANNELS.phoneStop, () => server?.stop("stopped"));
  ipcMain.handle(CHANNELS.phoneFileProgress, (_event, job: unknown, fraction: unknown) => {
    if (typeof job === "string" && typeof fraction === "number" && Number.isFinite(fraction)) asked.get(job)?.progress(fraction);
  });
  ipcMain.handle(CHANNELS.phoneFileMade, (_event, job: unknown, bytes: unknown) => {
    const waiting = typeof job === "string" ? asked.get(job) : undefined;
    if (!waiting) return;
    asked.delete(job as string);
    if (bytes instanceof Uint8Array && bytes.length > 0) waiting.resolve(bytes);
    else waiting.reject(new Error("phone_file_not_made"));
  });

  return { stop: () => server?.stop("stopped") };
}
