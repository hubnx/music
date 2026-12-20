import { expect, it, vi } from "vitest";
import { CHANNELS, type MusicApi } from "../src/shared/app-api.ts";

const { exposeInMainWorld, invoke } = vi.hoisted(() => ({ exposeInMainWorld: vi.fn(), invoke: vi.fn() }));
vi.mock("electron", () => ({ contextBridge: { exposeInMainWorld }, ipcRenderer: { invoke } }));

it("reviews every permission exposed to the window and never forwards a capture target", async () => {
  await import("../electron/preload.ts");
  expect(exposeInMainWorld).toHaveBeenCalledExactlyOnceWith("music", expect.any(Object));
  const api: MusicApi = exposeInMainWorld.mock.calls[0]![1];
  expect(Object.keys(api).sort()).toEqual([
    "status", "setUp", "makeSong", "cancel", "songs", "rename", "moveToTrash", "keepTake", "redoPart", "restyle",
    "showInFolder", "saveCopy", "songsFolder", "chooseSongsFolder", "removeDownloads", "downloadsBytes", "openWebsite",
    "appVersion", "update", "onUpdate", "installUpdate", "updateSource", "checkForUpdates", "onCheckForUpdatesAsked",
    "licenses", "openLicenseSource", "openChromiumNotices", "onLicensesAsked", "whatsNew", "songsFolderMoved",
    "captureFeedbackPicture", "releaseFeedbackPicture", "feedbackDetails", "checkIn", "firstWeekNumbers", "sendFirstWeekNumbers",
    "makeExtraTake", "claimTake", "fixLine", "noteLineFix", "noteFailureReport", "noteLyricVideo", "phoneNetworks",
    "phoneStart", "phoneAnotherPhone", "phoneStop", "phoneState", "onPhone", "onPhoneFileAsked", "noteBestTake",
    "sendFeedback", "onStatus", "onSongProgress",
  ].sort());
  Reflect.apply(api.captureFeedbackPicture, api, [{ x: 1 }]);
  expect(invoke).toHaveBeenCalledExactlyOnceWith(CHANNELS.captureFeedbackPicture);
});
