/**
 * Check scripts wait on observable state, not fixed sleeps: a `waitForTimeout(` followed within 3 lines by `check(`
 * fails naming `file:line`, unless the wait's line or the line above it carries the marker comment saying it proves
 * something doesn't happen.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const SCRIPTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "scripts");
const ALLOWED_MARKER = "// a wait that proves something doesn't happen";

export function fixedWaitFaults(source: string, file: string): string[] {
  const lines = source.split(/\r?\n/);
  const faults: string[] = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    if (!line.includes("waitForTimeout(")) continue;
    if (line.includes(ALLOWED_MARKER) || (lines[index - 1]?.includes(ALLOWED_MARKER) ?? false)) continue;
    if (lines.slice(index + 1, index + 4).some((next) => next.includes("check("))) faults.push(`${file}:${index + 1}`);
  }
  return faults;
}

it("flags waitForTimeout( when any of the next 3 lines contains check(", () => {
  const bad = [
    "await page.waitForTimeout(250);",
    "const ready = await page.isVisible('.ok');",
    "check(ready, 'settled');",
  ].join("\n");
  expect(fixedWaitFaults(bad, "planted.ts")).toEqual(["planted.ts:1"]);
});

it("allows waitForTimeout( before check( when marked on the same line or the line above", () => {
  const marked = [
    `await page.waitForTimeout(4000); ${ALLOWED_MARKER}: no third take starts`,
    "check(count === 2, 'still two');",
    `${ALLOWED_MARKER}: dialog stays closed`,
    "await page.waitForTimeout(4000);",
    "check(open === false, 'still closed');",
  ].join("\n");
  expect(fixedWaitFaults(marked, "allowed.ts")).toEqual([]);
});

it("no script in app/scripts/*.ts sleeps before check( without the marker", () => {
  const files = readdirSync(SCRIPTS).filter((file) => file.endsWith(".ts")).sort();
  const faults = files.flatMap((file) => fixedWaitFaults(readFileSync(path.join(SCRIPTS, file), "utf8"), file));
  expect(faults).toEqual([]);
});
