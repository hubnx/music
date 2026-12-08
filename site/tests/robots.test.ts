/**
 * What crawlers are told (src/site.ts › robotsTxt): the pages open, the installers closed. Crawlers took every
 * installer whole and were counted as people (by the download counter, 2026-11-17); a rule that closed the pages
 * would drop the site from search with no error anywhere.
 */
import { expect, it } from "vitest";
import { robotsTxt } from "../src/site.ts";

it("keeps crawlers off the installers and on the pages", () => {
  const lines = robotsTxt().split("\n");
  expect(lines).toContain("Disallow: /download/");
  expect(lines).toContain("Allow: /");
  expect(lines.filter((line) => line.startsWith("Disallow:"))).toEqual(["Disallow: /download/"]);
});
