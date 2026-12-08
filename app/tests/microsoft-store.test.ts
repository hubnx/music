/**
 * The Microsoft Store copy's data folder (electron/microsoft-store.ts): in its package's own folder, which Windows
 * doesn't redirect, so uv's Python link points where its files are (every Store copy's setup stopped there until
 * 0.1.48), named by the family name Windows gives the package Partner Center reserved.
 */
import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { MICROSOFT_STORE_FAMILY_NAME, MICROSOFT_STORE_IDENTITY, microsoftStoreDataFolder } from "../electron/microsoft-store.ts";

/** Windows' publisher id: the first 8 bytes of SHA-256 over the publisher in UTF-16LE, a zero bit added, in
 * base32 with its own alphabet (no i, l, o or u). */
function publisherId(publisher: string): string {
  const bits = [...createHash("sha256").update(Buffer.from(publisher, "utf16le")).digest().subarray(0, 8)]
    .map((byte) => byte.toString(2).padStart(8, "0")).join("") + "0";
  const alphabet = "0123456789abcdefghjkmnpqrstvwxyz";
  return Array.from({ length: 13 }, (_, index) => alphabet[parseInt(bits.slice(index * 5, index * 5 + 5), 2)]).join("");
}

it("names the package as Windows does for the identity the package carries", () => {
  expect(`${MICROSOFT_STORE_IDENTITY.identityName}_${publisherId(MICROSOFT_STORE_IDENTITY.publisher)}`).toBe(MICROSOFT_STORE_FAMILY_NAME);
  expect(MICROSOFT_STORE_FAMILY_NAME).toBe("HubNexus.Songbrew_mp5mczvkr443g"); // Partner Center's
});

it("keeps the data in the package's own folder, not in the AppData Windows redirects", () => {
  expect(microsoftStoreDataFolder("C:\\Users\\sam\\AppData\\Local", "Songbrew"))
    .toBe("C:\\Users\\sam\\AppData\\Local\\Packages\\HubNexus.Songbrew_mp5mczvkr443g\\LocalCache\\Local\\Songbrew");
});
