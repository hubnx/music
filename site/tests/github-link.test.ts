/**
 * The code's home is linked from every page's footer, the home page and /about/ (decided 2026-12-14: the repo
 * linked wherever the app is talked about), so a rewrite can't drop it unseen.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { WEBSITE_PAGES } from "../../app/src/shared/app-api.ts";
import { renderFooter } from "../src/footer.ts";

const site = path.resolve(import.meta.dirname, "..");

it("every page's footer links the code on GitHub", () => {
  expect(renderFooter()).toContain(`href="${WEBSITE_PAGES.github}"`);
});

it.each(["index.html", "about/index.html"])("%s links the code on GitHub", (page) => {
  expect(readFileSync(path.join(site, page), "utf8")).toContain('href="%GITHUB_URL%"');
});
