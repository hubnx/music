/**
 * The feedback page sends people to the folder the app really writes its logs in. That folder kept the app's first name
 * when the app was renamed, and from 2026-11-19 to 2026-12-17 the page named one that doesn't exist.
 */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("every logs folder on the feedback page comes from the app's data folder, never its shown name", () => {
  const page = readFileSync(new URL("../feedback/index.html", import.meta.url), "utf8");
  const folders = [...page.matchAll(/<code>([^<]*logs)<\/code>/g)].map((match) => match[1]!);
  expect(folders).toHaveLength(5);
  for (const folder of folders) expect(folder).toMatch(/%(DATA_FOLDER|MAC_APP_STORE_DATA|MICROSOFT_STORE_DATA)%/);
});
