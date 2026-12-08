/** The window: the setup screen until the engine is ready, then the studio. */
import icon from "../../brand/favicon.svg?url"; // the one source of the icon (render-icons.ts)
import { offerCheckIn } from "./check-in.ts";
import { required } from "./dom.ts";
import { PhoneView } from "./phone-view.ts";
import { PlayerBar } from "./player-bar.ts";
import { openSettings } from "./settings-view.ts";
import { renderSetup } from "./setup-view.ts";
import { OPEN_SOURCE_VERSION, RENAME_VERSION, type EngineStatus } from "./shared/app-api.ts";
import { Studio } from "./studio-view.ts";
import { UpdateView } from "./update-view.ts";
import { okButton, openOpenSourceNote, openRenameNote, openWhatsNew } from "./whats-new-view.ts";
import { words } from "./words.ts";
import { openLicenses } from "./licenses-view.ts";

const api = window.music;
const screen = required<HTMLElement>("#screen");
const player = new PlayerBar(required<HTMLElement>("#player"));
let studio: Studio | null = null;

document.title = words.appName;
required<HTMLImageElement>("#app-icon").src = icon;
required("#app-name").textContent = words.appName;
// A newer version (electron/updates.ts): its notice, Settings › About's line, What's new before it installs.
const updates = new UpdateView(api, required<HTMLElement>("#update-notice"));
// Send to your phone (phone-view.ts): its dialog, its notice while sharing, and the files a phone asks for.
const phone = new PhoneView(api, required<HTMLDialogElement>("#phone"), required<HTMLElement>("#phone-notice"));
const settingsDialog = required<HTMLDialogElement>("#settings");
const settingsButton = required<HTMLButtonElement>("#open-settings");
settingsButton.textContent = words.settings;
settingsButton.onclick = () => void openSettings(api, settingsDialog, updates, phone);
// The Mac's app menu, Check for Updates…: Settings opens at About, where the check shows what it found.
// The Mac's Help menu: Open-source Licenses (electron/menu.ts).
api.onLicensesAsked(() => void openLicenses(api));
api.onCheckForUpdatesAsked(async () => {
  if (!settingsDialog.open) await openSettings(api, settingsDialog, updates, phone);
  settingsDialog.querySelector(".update-row")?.scrollIntoView({ block: "nearest" });
  await updates.check();
});

// Restarting would cut short setup or a song being made: Restart to update waits for neither to be under way.
const songsUnderWay = new Set<string>();
let settingUp = false;
function showRestart(): void {
  updates.setBusy(settingUp || songsUnderWay.size > 0);
}

/** On the studio's first showing in this window: what changed, once on a new version's first open, then the first
 * week's check-in once seven days have passed; never both at once. Once a window, though the studio is made again
 * when the engine goes back to setting up (review, 2026-11-13). */
let firstOpened = false;
async function firstOpen(): Promise<void> {
  if (firstOpened) return;
  firstOpened = true;
  const notes = await api.whatsNew().catch((error: unknown) => {
    console.error("whats_new_failed", error);
    return [];
  });
  // A copy that last opened a version from before the rename is told first, then any other news; the rename's own line
  // isn't said twice.
  if (notes.some((note) => note.version === RENAME_VERSION)) {
    await openRenameNote(await api.songsFolderMoved().catch(() => false));
  }
  if (notes.some((note) => note.version === OPEN_SOURCE_VERSION)) {
    await openOpenSourceNote(() => void api.openWebsite("github").catch((error: unknown) => console.error("open_github_failed", error)));
  }
  const others = notes.filter((note) => note.version !== RENAME_VERSION);
  if (others.length) await openWhatsNew(others, [okButton()]);
  // Once the models are in: its numbers then name the computer, which the engine says only once it's ready
  // (review, 2026-11-14: a press during the load sent "not known yet" on a copy's first 0.1.34 open).
  await engineReady();
  await offerCheckIn(api, required<HTMLElement>("#check-in"));
}

let readyNow = false;
const readyWaiters: (() => void)[] = [];
/** Resolves once the engine is ready (at once if it is). */
function engineReady(): Promise<void> {
  return readyNow ? Promise.resolve() : new Promise((resolve) => readyWaiters.push(resolve));
}

function show(status: EngineStatus): void {
  readyNow = status.state === "ready";
  if (readyNow) readyWaiters.splice(0).forEach((resolve) => resolve());
  settingUp = status.state === "setting_up";
  showRestart();
  // The models load each time the app opens, about a minute on an M3 Pro (the laptop test, 2026-11-04):
  // the studio is there meanwhile, to type an idea into, and Make song waits for them.
  const loading = status.state === "setting_up" && status.step === "loading";
  if (status.state === "ready" || loading) {
    if (!studio) void firstOpen();
    studio ??= new Studio(api, screen, player, phone); // keeps what's typed and playing across status updates
    studio.setReady(status.state === "ready" ? status.warnings : null, status.state === "ready" ? status.computer : null);
  } else {
    studio = null;
    player.hide();
    renderSetup(screen, status, api);
  }
}

api.onStatus(show);
api.onSongProgress((progress) => {
  // A take made in the background holds nothing up: the update's Restart calls it off (electron/main.ts).
  if (studio?.isBackground(progress.songId)) {
    studio.onProgress(progress);
    return;
  }
  if (progress.state === "writing" || progress.state === "music") songsUnderWay.add(progress.songId);
  else songsUnderWay.delete(progress.songId);
  showRestart();
  studio?.onProgress(progress);
});
show(await api.status());
await updates.start();
