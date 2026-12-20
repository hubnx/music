/**
 * What a screen reader meets on each screen, read from Chromium's accessibility tree, the one VoiceOver and Narrator
 * read (docs/features/player-and-library.md › Next: a screen-reader pass before launch). On every screen and dialog:
 * every control has a name, no picture is left unnamed, the Tab key reaches each control in an order printed here to
 * read, never lands on something hidden, and always shows where it is; a name holds the words on its control; a dialog
 * keeps Tab inside it; the studio has its live region. Run on the stand-in engine, hidden, never speaking: real
 * VoiceOver would take the screen and the speakers, so a person hears it first. Fails loudly.
 *
 *   pnpm build && pnpm exec node scripts/check-accessibility.ts
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Page } from "playwright-core";
import { SCREENS, tourScreens } from "./screen-tour.ts";
import { appFolder, watchFrontmost } from "./start.ts";
// Behind whatever the developer is doing: fails loudly if the app in front changed (start.ts › watchFrontmost).
const stillBehind = watchFrontmost();

const local = path.resolve(appFolder, "..", "local");
const failures: string[] = [];
const report: string[] = [];

function check(passed: boolean, what: string): void {
  console.log(`${passed ? "ok" : "FAILED"}: ${what}`);
  if (!passed) failures.push(what);
}

/** Roles a person acts on, each of which a screen reader must be able to name. */
const CONTROLS = new Set(["button", "link", "textbox", "searchbox", "combobox", "listbox", "slider", "spinbutton", "checkbox", "radio",
  "switch", "tab", "menuitem", "menuitemcheckbox", "menuitemradio", "option", "treeitem", "PopUpButton", "ToggleButton", "DisclosureTriangle"]);

interface AxNode {
  readonly ignored: boolean;
  readonly role?: { readonly value?: string };
  readonly name?: { readonly value?: string };
  readonly backendDOMNodeId?: number;
}

/** Every control and picture without a name, from the whole tree as Chromium gives it to a screen reader. */
async function unnamed(page: Page): Promise<string[]> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("Accessibility.enable");
    const { nodes } = await cdp.send("Accessibility.getFullAXTree") as { nodes: AxNode[] };
    const found: string[] = [];
    for (const node of nodes) {
      const role = node.role?.value ?? "";
      if (node.ignored || !(CONTROLS.has(role) || role === "image") || (node.name?.value ?? "").trim() !== "") continue;
      const described = node.backendDOMNodeId === undefined ? null
        : await cdp.send("DOM.describeNode", { backendNodeId: node.backendDOMNodeId }).catch(() => null) as { node: { localName: string; attributes?: string[] } } | null;
      const attributes = described?.node.attributes ?? [];
      const className = attributes[attributes.indexOf("class") + 1] ?? "";
      found.push(`${role} <${described?.node.localName ?? "?"}${attributes.includes("class") ? ` class="${className}"` : ""}>`);
    }
    return found;
  } finally {
    await cdp.detach();
  }
}

interface Stop {
  readonly key: number;
  readonly said: string;
  readonly visible: boolean;
  readonly marked: boolean;
  readonly labelInName: boolean;
  readonly inDialog: boolean;
}

/** Tab from the top until focus comes round again (at most 150 stops), each stop as a screen reader says it. */
async function tabOrder(page: Page, deadline: number): Promise<Stop[]> {
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    document.querySelectorAll("[data-tab-stop]").forEach((element) => element.removeAttribute("data-tab-stop"));
  });
  const stops: Stop[] = [];
  for (let press = 0; press < 150; press++) {
    await page.keyboard.press("Tab");
    const stop = await page.evaluate((count) => {
      const element = document.activeElement as HTMLElement | null;
      if (!element || element === document.body) return null;
      const seen = element.getAttribute("data-tab-stop");
      if (seen !== null) return { key: Number(seen), visible: true, marked: true, labelInName: true, inDialog: false, again: true };
      element.setAttribute("data-tab-stop", String(count));
      // A control drawn by what it sits on (the song's position slider over its drawing, opacity 0) shows where it is
      // through that wrapper, which takes the ring by :has(:focus-visible): judged there.
      const shown = getComputedStyle(element).opacity === "0" && element.parentElement ? element.parentElement : element;
      const box = shown.getBoundingClientRect();
      const style = getComputedStyle(shown);
      const visible = box.width > 0 && box.height > 0 && style.visibility !== "hidden" && Number(style.opacity) > 0;
      // Where focus is must show: the app's :focus-visible ring is an outline or a box shadow.
      const marked = element.matches(":focus-visible") && (style.outlineStyle !== "none" || style.boxShadow !== "none");
      // The dialog on top: one opened from another (the licenses from Settings) is the last open in the page.
      const openDialog = [...document.querySelectorAll("dialog[open]")].at(-1);
      // The name holds the words on the control (WCAG 2.5.3), so saying them to Voice Control or Voice Access reaches it.
      const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
      const label = element.getAttribute("aria-label");
      const labelInName = !label || plain(element.innerText) === "" || plain(label).includes(plain(element.innerText));
      return { key: count, visible, marked, labelInName, inDialog: openDialog ? openDialog.contains(element) : true, again: false };
    }, press);
    if (!stop || stop.again) break;
    // The snapshot's first line is YAML: a role and name holding ": " come single-quoted, their own quotes doubled.
    const ariaTimeout = Math.max(250, Math.min(3000, deadline - Date.now()));
    const said = (await page.locator(`[data-tab-stop="${stop.key}"]`).ariaSnapshot({ timeout: ariaTimeout }).catch(() => "(unreadable)")).split("\n")[0]!
      .replace(/^- /, "").replace(/:$/, "").replace(/^'((?:[^']|'')*)'/, (_, inner: string) => inner.replaceAll("''", "'"));
    stops.push({ key: stop.key, said, visible: stop.visible, marked: stop.marked, labelInName: stop.labelInName, inDialog: stop.inDialog });
    if (said === "(unreadable)" && Date.now() >= deadline) break;
  }
  return stops;
}

const TAB_WALK_TIMEOUT_MS = 20_000;

/** Walks the Tab order again on fresh stops if a redraw made a stop unreadable, until every stop reads or the
 * deadline expires. */
async function readableTabOrder(page: Page, screen: string, timeoutMs = TAB_WALK_TIMEOUT_MS): Promise<{ stops: Stop[]; attempts: number; elapsedMs: number }> {
  const started = Date.now();
  const deadline = started + timeoutMs;
  let attempts = 0;
  let stops: Stop[] = [];
  while (true) {
    attempts++;
    stops = await tabOrder(page, deadline);
    const unreadable = stops.filter((stop) => stop.said === "(unreadable)");
    if (unreadable.length === 0 || Date.now() >= deadline) {
      return { stops, attempts, elapsedMs: Date.now() - started };
    }
    const paintBudget = Math.max(50, deadline - Date.now());
    await page.evaluate(({ budget, screenName, attempt, unreadableCount, totalStops }) => new Promise<void>((resolve, reject) => {
      let frames = 0;
      let rafId = 0;
      const timer = setTimeout(() => {
        cancelAnimationFrame(rafId);
        reject(new Error(
          `${screenName}: paint wait timed out after ${budget} ms before retrying Tab order `
          + `(saw ${frames}/2 frames, visibility=${document.visibilityState}, `
          + `${unreadableCount}/${totalStops} stops unreadable on attempt ${attempt})`,
        ));
      }, budget);
      rafId = requestAnimationFrame(() => {
        frames = 1;
        rafId = requestAnimationFrame(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }), { budget: paintBudget, screenName: screen, attempt: attempts, unreadableCount: unreadable.length, totalStops: stops.length });
  }
}

/** One screen or dialog, as a screen reader meets it. */
async function audit(page: Page, screen: string): Promise<void> {
  const missing = await unnamed(page);
  check(missing.length === 0, `${screen}: every control and picture has a name${missing.length ? ` (unnamed: ${missing.join(", ")})` : ""}`);
  const { stops, attempts, elapsedMs } = await readableTabOrder(page, screen);
  const unreadable = stops.filter((stop) => stop.said === "(unreadable)");
  check(unreadable.length === 0,
    `${screen}: every Tab stop could be read${unreadable.length ? ` (${unreadable.length} still unreadable after ${attempts} walks in ${(elapsedMs / 1000).toFixed(1)} s)` : ""}`);
  check(stops.length > 0, `${screen}: Tab reaches its controls (${stops.length})`);
  const hidden = stops.filter((stop) => !stop.visible);
  check(hidden.length === 0, `${screen}: Tab never lands on something hidden${hidden.length ? ` (${hidden.map((stop) => stop.said).join("; ")})` : ""}`);
  const unmarked = stops.filter((stop) => !stop.marked);
  check(unmarked.length === 0, `${screen}: every stop shows where focus is${unmarked.length ? ` (not shown: ${unmarked.map((stop) => stop.said).join("; ")})` : ""}`);
  const escaped = stops.filter((stop) => !stop.inDialog);
  check(escaped.length === 0, `${screen}: an open dialog keeps Tab inside it${escaped.length ? ` (left for: ${escaped.map((stop) => stop.said).join("; ")})` : ""}`);
  // Playwright says a stop as `role "name"`, or `role: text` for what its text names; a bare role has nothing to say.
  const nameless = stops.filter((stop) => !/^[\w-]+\s*(?:"[^"]+"|:\s*\S)/.test(stop.said));
  check(nameless.length === 0, `${screen}: every Tab stop is said with a name${nameless.length ? ` (${nameless.map((stop) => stop.said).join("; ")})` : ""}`);
  const unsayable = stops.filter((stop) => !stop.labelInName);
  check(unsayable.length === 0, `${screen}: every name holds its control's own words${unsayable.length ? ` (${unsayable.map((stop) => stop.said).join("; ")})` : ""}`);
  report.push(`## ${screen}`, "", ...stops.map((stop, index) => `${index + 1}. ${stop.said}`), "");
}

// The studio's live region, and focus kept when the extra take redraws the list, asked of the screens they're on.
failures.push(...await tourScreens(async ({ page, screen }) => {
  if (screen === SCREENS.studioEmpty) {
    const live = page.locator("[aria-live]").first();
    check(await live.count() === 1 && /polite|assertive/.test(await live.getAttribute("aria-live") ?? ""), "the studio has a live region for what happens out of sight");
  }
  if (screen === SCREENS.extraTake) {
    check(await page.evaluate(() => document.activeElement?.classList.contains("song-item") === true),
      "focus stays on the song's row in the list when the extra take arrives and the list is drawn again");
  }
  await audit(page, screen);
}));

const out = path.join(local, "accessibility");
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await writeFile(path.join(out, "tab-order.md"), `# What Tab reaches, as a screen reader says it\n\n${report.join("\n")}`);
console.log(`the Tab order of each screen: ${path.join(out, "tab-order.md")}`);
const moved = stillBehind();
if (moved) failures.push(moved);
if (failures.length) {
  console.error(`${failures.length} accessibility checks failed`);
  process.exit(1);
}
console.log("accessibility checks passed");
