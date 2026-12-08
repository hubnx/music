/**
 * The app links these addresses (app/src/shared/app-api.ts › WEBSITE_PAGES): each page and anchor
 * must exist here, or a button in the app leads nowhere.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { WEBSITE_PAGES } from "../../app/src/shared/app-api.ts";
import { SITE_URL } from "../src/site.ts";

const site = path.resolve(import.meta.dirname, "..");
const ours = Object.entries(WEBSITE_PAGES).filter(([, address]) => address.startsWith(SITE_URL));

it.each(ours)("the app's %s link, %s, has its page and anchor", (_name, address) => {
  const url = new URL(address);
  const file = path.join(site, url.pathname, "index.html");
  expect(existsSync(file)).toBe(true);
  if (url.hash) expect(readFileSync(file, "utf8")).toContain(`id="${url.hash.slice(1)}"`);
});
