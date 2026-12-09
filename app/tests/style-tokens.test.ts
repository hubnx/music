/**
 * Every space, type size, corner, weight and color in the app's, the phone page's and the website's styles comes from
 * brand/tokens.css or brand/colors.css: values picked one at a time are how 80 one-offs crept
 * in before the overhaul of 12-09. A literal kept on purpose says why in a comment on its line starting "token-exempt:".
 * Not checked: widths and heights (icons and bars have their own), and app/scripts/licenses/licenses.css, a copy of the
 * shared web parts' that is never edited here (its README).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const MUSIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const STYLE_FILES = ["app/src/styles.css", "app/src/phone/phone.css", "site/src/styles.css"];
const TOKEN_FILES = ["brand/tokens.css", "brand/colors.css"];

const SPACING = /^(padding|margin|gap|row-gap|column-gap|inset)(-[a-z-]+)?$/;
// 0, 1 and 2 px: a hairline's width, or a nudge smaller than the scale's first step.
const HAIRLINES = new Set(["0", "1", "2"]);

function definedTokens(css: string): Set<string> {
  return new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((definition) => definition[1]!));
}

function tokenFaults(css: string, tokens: Set<string>): string[] {
  const exempt = new Set(css.split("\n").flatMap((line, index) => (/\/\*\s*token-exempt:/.test(line) ? [index + 1] : [])));
  // Comments blanked, not removed, so each declaration keeps its line number.
  const code = css.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "));
  const known = new Set([...tokens, ...definedTokens(code)]);
  const faults: string[] = [];
  for (const declaration of code.matchAll(/([a-z-]+)\s*:\s*([^;{}]+);/g)) {
    const property = declaration[1]!;
    const value = declaration[2]!.trim();
    const line = code.slice(0, declaration.index).split("\n").length;
    if (exempt.has(line) || property.startsWith("--")) continue;
    const literal = value.replace(/var\([^()]*\)/g, "");
    const missing = [...value.matchAll(/var\((--[a-z0-9-]+)/g)].map((use) => use[1]!).find((name) => !known.has(name));
    const fault = missing ? `${missing} is no token`
      : /#[0-9a-f]{3,8}\b/i.test(value) ? "a color not from colors.css"
      : SPACING.test(property) && [...literal.matchAll(/(?<![\w.-])(\d*\.?\d+)px/g)].some((length) => !HAIRLINES.has(length[1]!)) ? "a space not on the --space scale"
      : (property === "font-size" || property === "font") && /\d(px|rem)\b/.test(literal) ? "a type size not from --text"
      : property === "border-radius" && /\d(px|rem)\b/.test(literal) ? "a corner not from --radius"
      : property === "font-weight" && /\b\d{3}\b/.test(literal) ? "a weight not from --weight"
      : null;
    if (fault) faults.push(`${line}: ${property}: ${value} (${fault})`);
  }
  return faults;
}

const TOKENS = new Set(TOKEN_FILES.flatMap((file) => [...definedTokens(readFileSync(path.join(MUSIC, file), "utf8"))]));

it("the check finds a literal space, size, corner, weight, color and an unknown token, and passes hairlines and marked lines", () => {
  const css = [
    ".a {",
    "  padding: 10px var(--space-2);",
    "  font-size: 14px;",
    "  border-radius: 6px;",
    "  font-weight: 600;",
    "  color: #fff;",
    "  gap: var(--space-9);",
    "  border: 1px solid var(--line);",
    "  margin-top: 1px;",
    "  margin-top: 3px; /* token-exempt: centered on the first line */",
    "  gap: var(--space-2);",
    "}",
  ].join("\n");
  expect(tokenFaults(css, TOKENS).map((fault) => Number(fault.split(":")[0]))).toEqual([2, 3, 4, 5, 6, 7]);
});

it.each(STYLE_FILES)("%s takes every space, type size, corner, weight and color from the tokens", (file) => {
  expect(tokenFaults(readFileSync(path.join(MUSIC, file), "utf8"), TOKENS)).toEqual([]);
});
