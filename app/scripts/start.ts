/**
 * Starts the built app. Without ELECTRON_RUN_AS_NODE, which VS Code's terminal passes on and which
 * makes Electron run as plain Node, with no app or window (2026-11-02).
 */
import { execFileSync, spawn } from "node:child_process";
import { APP_ID } from "../src/shared/app-api.ts";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The environment the app is started with. Behind by default: every check runs the app unseen, with no focus, Dock
 * icon or sound (electron/main.ts › BEHIND), so a check never takes the screen; `pnpm dev` alone shows it. */
export function electronEnvironment(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = { ...process.env, MUSIC_BEHIND: "1", ...extra };
  delete environment.ELECTRON_RUN_AS_NODE;
  return environment;
}

/** What macOS calls our app, packaged and as the store copy's sandbox check (check-sandbox.ts gives it that id), from
 * the one id: check-package.ts and check-sandbox.ts check each copy's Info.plist against it, so a renamed or re-identified
 * copy can't slip past the watch below (hubnx Agent's checks passed blind that way, 2026-11-20). */
export const OUR_APPS: readonly string[] = [APP_ID, `${APP_ID}.check`];
/** The app run from the repo is Electron's own, an id every Electron app run from a repo shares (other chats' checks
 * too): it's ours only from this repo's node_modules. */
const ELECTRON_FROM_A_REPO = "com.github.Electron";

/** The app in front on this Mac (its bundle id and where it is), or null elsewhere or when it can't tell. */
function frontApp(): { id: string; bundle: string } | null {
  if (process.platform !== "darwin") return null;
  try {
    const asn = execFileSync("lsappinfo", ["front"], { encoding: "utf8" }).trim();
    const field = (name: string) => execFileSync("lsappinfo", ["info", "-only", name, asn], { encoding: "utf8" }).trim().replace(/^.*=\s*"?|"$/g, "");
    const id = field("bundleid");
    return id ? { id, bundle: field("bundlepath") } : null;
  } catch {
    return null; // can't tell: never a failure of its own
  }
}

/** Whether the app in front is ours: by id, or Electron's own run from this repo. */
export function ours(front: { id: string; bundle: string }): boolean {
  return OUR_APPS.includes(front.id) || (front.id === ELECTRON_FROM_A_REPO && front.bundle.startsWith(appFolder));
}

/** Watches the app in front from now, about once a second, until the returned function is called at the check's end:
 * it says if ours was ever in front, for the check to fail loudly. Sampled all along, not only at the start and the
 * end: a copy that came to the front and quit before the end (Squirrel's relaunch after an update, 2026-11-20) left
 * the developer's own app in front again by then. */
export function watchFrontmost(): () => string | null {
  const before = frontApp();
  let taken: string | null = null;
  const sample = () => {
    const now = frontApp();
    if (!taken && now && ours(now) && !(before && ours(before))) taken = `${now.id} came to the front (from ${before?.id ?? "unknown"}) at ${new Date().toISOString()}: a check took the screen`;
  };
  const timer = setInterval(sample, 1000);
  timer.unref();
  return () => {
    clearInterval(timer);
    sample();
    if (taken) return taken;
    const after = frontApp();
    // Another app quitting or the developer switching moves the front too (another run's test window closing left Finder
    // in front, 2026-11-18): said, never a failure.
    if (before && after && before.id !== after.id) console.log(`note: the app in front changed from ${before.id} to ${after.id}, not ours`);
    return null;
  };
}

/** Electron's program in node_modules: looked up when asked, so that check-package.ts runs where it
 * isn't installed (the Windows check). */
export function electronProgram(): string {
  return createRequire(import.meta.url)("electron") as unknown as string;
}

export const appFolder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // pnpm dev: the person wants to see it.
  spawn(electronProgram(), [appFolder], { env: electronEnvironment({ MUSIC_BEHIND: "" }), stdio: "inherit" }).on("exit", (code) => process.exit(code ?? 0));
}
