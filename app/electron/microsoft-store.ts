/**
 * The Microsoft Store's package: the identity Partner Center reserved for it, which
 * scripts/package.ts packs, and where the installed copy keeps its data, which electron/paths.ts uses.
 */
import path from "node:path";

/** The package's identity must match Partner Center's reservation exactly, or Partner Center refuses the upload. */
export const MICROSOFT_STORE_IDENTITY = {
  identityName: "HubNexus.Songbrew",
  publisher: "CN=5458573A-9726-40B7-A091-CEC1D0E2F4D0",
  publisherDisplayName: "Hub Nexus",
} as const;

/** What Windows names the installed package by: the identity's name and a hash of its publisher (the test derives
 * it from MICROSOFT_STORE_IDENTITY, so the two can't drift apart). */
export const MICROSOFT_STORE_FAMILY_NAME = "HubNexus.Songbrew_mp5mczvkr443g";

/**
 * The Store copy's data folder is in the package's own folder, never under %APPDATA%. Windows redirects a packaged
 * app's writes under AppData to the package's LocalCache, so the files aren't where the app asked for them. uv's
 * link from Python's minor version to its patch folder then names the path asked for, which doesn't exist, so
 * every Store copy's setup stopped at uv's Python step (the first report, 2026-11-22; uv issue #19622;
 * docs/features/distribution.md › The store copies). Nothing redirects the package's own folder, and Windows
 * removes it with the app.
 */
export function microsoftStoreDataFolder(localAppData: string, folderName: string): string {
  return path.win32.join(localAppData, "Packages", MICROSOFT_STORE_FAMILY_NAME, "LocalCache", "Local", folderName);
}
