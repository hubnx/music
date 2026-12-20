/**
 * The clarity check's layout half, measured rather than eyeballed (its rules for alignment and room, and for every
 * screen size): every screen and dialog of the tour (screen-tour.ts) at the four window sizes the
 * screenshots use, from a small window to a wide one. At each: nothing scrolls sideways, no text is cut off, no two
 * controls overlap, buttons side by side share their height, every control is at least 24 px each way (WCAG 2.5.8),
 * no radio or checkbox is squeezed out of shape, and no text is smaller than 11 px. Layout is the same in light and
 * dark, so it's measured once; the screenshots (`pnpm screens`) are where color is looked at. Hidden and silent.
 * Fails loudly, each fault with where it is.
 *
 *   pnpm build && pnpm exec node scripts/check-layout.ts
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ElectronApplication, Page } from "playwright-core";
import { tourScreens } from "./screen-tour.ts";
import { appFolder, watchFrontmost } from "./start.ts";
// Behind whatever the developer is doing: fails loudly if the app in front changed (start.ts › watchFrontmost).
const stillBehind = watchFrontmost();

const local = path.resolve(appFolder, "..", "local");
const failures: string[] = [];
const report: string[] = [];

/** screens.ts' sizes: a small window, half a laptop's screen, a laptop's, a wide desktop's. */
const SIZES = [
  { name: "small", width: 400, height: 640 },
  { name: "half", width: 760, height: 800 },
  { name: "laptop", width: 1280, height: 800 },
  { name: "wide", width: 1920, height: 1080 },
] as const;

/** What one screen at one size gets wrong, each fault as a short line naming the element. */
async function faultsOn(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const faults: string[] = [];
    const named = (element: Element) => {
      const text = (element.getAttribute("aria-label") ?? element.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
      return `${element.tagName.toLowerCase()}${element.classList.length ? `.${[...element.classList].join(".")}` : ""}${text ? ` "${text}"` : ""}`;
    };
    // What of an element can be seen: its box cut by every ancestor that clips (a column that scrolls, a dialog).
    const seen = (element: Element): DOMRect | null => {
      const box = element.getBoundingClientRect();
      let [left, top, right, bottom] = [box.left, box.top, box.right, box.bottom];
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        if (style.display === "none") return null;
        if (style.overflowX !== "visible" || style.overflowY !== "visible") {
          const clip = parent.getBoundingClientRect();
          [left, top, right, bottom] = [Math.max(left, clip.left), Math.max(top, clip.top), Math.min(right, clip.right), Math.min(bottom, clip.bottom)];
        }
      }
      [left, top, right, bottom] = [Math.max(left, 0), Math.max(top, 0), Math.min(right, innerWidth), Math.min(bottom, innerHeight)];
      return right - left > 0.5 && bottom - top > 0.5 ? new DOMRect(left, top, right - left, bottom - top) : null;
    };
    const visible = (element: Element) => {
      const style = getComputedStyle(element);
      // A closed entry's text isn't drawn, though Chromium still gives it a box.
      const closed = element.closest("details:not([open])");
      if (closed && !closed.querySelector(":scope > summary")?.contains(element)) return false;
      return style.visibility !== "hidden" && style.display !== "none" && !element.closest("[hidden], [inert], .visually-hidden");
    };
    // An open dialog covers the rest by design: only what's in the one on top is measured then.
    const top = [...document.querySelectorAll("dialog[open]")].at(-1) ?? document.body;

    if (document.documentElement.scrollWidth > innerWidth + 1) faults.push(`the window scrolls sideways (${document.documentElement.scrollWidth} px in ${innerWidth})`);
    for (const element of top.querySelectorAll<HTMLElement>("*")) {
      if (!visible(element)) continue;
      const style = getComputedStyle(element);
      const sideways = element.scrollWidth > element.clientWidth + 1 && element.clientWidth > 0;
      if (sideways && (style.overflowX === "auto" || style.overflowX === "scroll") && element.tagName !== "TEXTAREA" && element.tagName !== "PRE") {
        faults.push(`scrolls sideways: ${named(element)} (${element.scrollWidth} px in ${element.clientWidth})`);
      }
      // Cut off: clipped text with no ellipsis to say there's more.
      if (sideways && (style.overflowX === "hidden" || style.overflowX === "clip") && style.textOverflow !== "ellipsis" && (element.textContent ?? "").trim() && seen(element)) {
        faults.push(`text cut off: ${named(element)} (${element.scrollWidth} px in ${element.clientWidth})`);
      }
    }
    for (const node of [...top.querySelectorAll("*")].flatMap((element) => [...element.childNodes]).filter((child) => child.nodeType === Node.TEXT_NODE && child.textContent!.trim())) {
      const parent = node.parentElement!;
      if (!visible(parent) || !seen(parent)) continue;
      const size = parseFloat(getComputedStyle(parent).fontSize);
      if (size < 11) faults.push(`text too small to read: ${named(parent)} (${size} px)`);
    }

    // Controls: overlaps, size, and a row's shared height.
    const controls = [...top.querySelectorAll<HTMLElement>("button, a[href], input:not([type=hidden]), select, textarea, summary")]
      .filter(visible)
      // A control drawn by what it sits on (the position slider over the song's drawing) is measured as that, and a
      // radio or checkbox as its label, which takes the press too.
      .map((element) => getComputedStyle(element).opacity === "0" && element.parentElement ? element.parentElement
        : element instanceof HTMLInputElement && /^(radio|checkbox)$/.test(element.type) && element.closest("label") ? element.closest("label")! : element)
      .map((element) => ({ element, box: seen(element) }))
      .filter((control): control is { element: HTMLElement; box: DOMRect } => control.box !== null);
    for (const { element, box } of controls) {
      const full = element.getBoundingClientRect();
      // Only a control seen whole is sized: one half scrolled out of its column is smaller only on screen.
      const whole = Math.abs(full.width - box.width) < 1 && Math.abs(full.height - box.height) < 1;
      const inline = element.tagName === "A" && getComputedStyle(element).display === "inline"; // a link in a sentence: WCAG 2.5.8's exception
      if (whole && !inline && (box.width < 24 || box.height < 24)) faults.push(`too small to press: ${named(element)} (${Math.round(box.width)} × ${Math.round(box.height)} px)`);
    }
    // A radio or checkbox squeezed by its row is drawn out of shape.
    for (const box of top.querySelectorAll<HTMLInputElement>("input[type=radio], input[type=checkbox]")) {
      const drawn = box.getBoundingClientRect();
      if (visible(box) && seen(box) && Math.abs(drawn.width - drawn.height) >= 1) faults.push(`squeezed out of shape: ${named(box.closest("label") ?? box)} (${Math.round(drawn.width)} × ${Math.round(drawn.height)} px)`);
    }
    for (let one = 0; one < controls.length; one++) {
      for (let other = one + 1; other < controls.length; other++) {
        const [a, b] = [controls[one]!, controls[other]!];
        if (a.element.contains(b.element) || b.element.contains(a.element)) continue;
        const width = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
        const height = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
        if (width > 1 && height > 1) faults.push(`overlap: ${named(a.element)} and ${named(b.element)} (${Math.round(width)} × ${Math.round(height)} px)`);
      }
    }
    const buttons = controls.filter(({ element }) => element.tagName === "BUTTON");
    for (const { element, box } of buttons) {
      const beside = buttons.find((other) => other.element !== element && other.element.parentElement === element.parentElement
        && Math.abs(other.box.top - box.top) < 1 && Math.abs(other.box.height - box.height) >= 1);
      if (beside && box.height < beside.box.height) faults.push(`side by side, not the same height: ${named(element)} (${Math.round(box.height)} px) and ${named(beside.element)} (${Math.round(beside.box.height)} px)`);
    }
    return [...new Set(faults)];
  });
}

const RESIZE_TIMEOUT_MS = 10_000;

/** Resizes the window to `wanted`, waits for its outer size and rendered viewport to match (allowing for window
 * chrome), and waits for layout to paint before anything measures boxes. Refuses clamped or stale dimensions. */
async function resizeWindow(
  page: Page,
  running: ElectronApplication,
  wanted: { readonly width: number; readonly height: number },
  timeoutMs = RESIZE_TIMEOUT_MS,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  const target = await running.evaluate(async ({ BrowserWindow }, { width, height, timeout }) => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) throw new Error(`window closed before resizing to ${width} × ${height}`);
    const [beforeOuterWidth = 0, beforeOuterHeight = 0] = win.getSize();
    const [beforeContentWidth = 0, beforeContentHeight = 0] = win.getContentSize();
    const hasChromeBaseline = beforeOuterWidth > 0 && beforeOuterHeight > 0 && beforeContentWidth > 0 && beforeContentHeight > 0;
    const chromeWidth = Math.max(0, beforeOuterWidth - beforeContentWidth);
    const chromeHeight = Math.max(0, beforeOuterHeight - beforeContentHeight);
    win.setSize(width, height);
    const read = () => {
      const [outerWidth = 0, outerHeight = 0] = win.getSize();
      const [contentWidth = 0, contentHeight = 0] = win.getContentSize();
      return { outerWidth, outerHeight, contentWidth, contentHeight };
    };
    const matches = (state: ReturnType<typeof read>) => {
      if (state.outerWidth !== width || state.outerHeight !== height) return false;
      if (state.contentWidth <= 0 || state.contentHeight <= 0) return false;
      if (state.contentWidth > state.outerWidth || state.contentHeight > state.outerHeight) return false;
      if (hasChromeBaseline) {
        const nextChromeWidth = state.outerWidth - state.contentWidth;
        const nextChromeHeight = state.outerHeight - state.contentHeight;
        if (Math.abs(nextChromeWidth - chromeWidth) > 4 || Math.abs(nextChromeHeight - chromeHeight) > 4) return false;
      }
      return true;
    };
    let current = read();
    if (!matches(current)) {
      await new Promise<void>((resolve, reject) => {
        const finish = (error?: Error) => {
          clearTimeout(timer);
          clearInterval(poll);
          win.off("resize", onResize);
          win.off("closed", onClosed);
          if (error) reject(error);
          else resolve();
        };
        const onResize = () => {
          current = read();
          if (matches(current)) finish();
        };
        const onClosed = () => finish(new Error(`window closed while resizing to ${width} × ${height}`));
        const timer = setTimeout(() => {
          current = read();
          finish(new Error(
            `window did not reach ${width} × ${height} within ${timeout} ms `
            + `(outer ${current.outerWidth} × ${current.outerHeight}, content ${current.contentWidth} × ${current.contentHeight})`,
          ));
        }, timeout);
        const poll = setInterval(onResize, 25);
        win.on("resize", onResize);
        win.on("closed", onClosed);
        onResize();
      });
    }
    return current;
  }, { width: wanted.width, height: wanted.height, timeout: timeoutMs });

  const viewportTimeout = Math.max(100, deadline - Date.now());
  try {
    await page.waitForFunction(
      ({ expectedWidth, expectedHeight }) =>
        Math.abs(window.innerWidth - expectedWidth) <= 1 && Math.abs(window.innerHeight - expectedHeight) <= 1,
      { expectedWidth: target.contentWidth, expectedHeight: target.contentHeight },
      { timeout: viewportTimeout },
    );
  } catch {
    const viewport = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight })).catch(() => null);
    throw new Error(
      `viewport did not match content size ${target.contentWidth} × ${target.contentHeight} for window ${wanted.width} × ${wanted.height} within ${timeoutMs} ms`
      + (viewport ? ` (got ${viewport.width} × ${viewport.height})` : ""),
    );
  }

  const paintTimeout = Math.max(100, deadline - Date.now());
  await page.evaluate((timeout) => new Promise<void>((resolve, reject) => {
    let rafId = 0;
    const timer = setTimeout(() => {
      cancelAnimationFrame(rafId);
      reject(new Error(`layout did not paint within ${timeout} ms`));
    }, timeout);
    rafId = requestAnimationFrame(() => {
      rafId = requestAnimationFrame(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }), paintTimeout);

  const settledWindow = await running.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) return null;
    const [outerWidth = 0, outerHeight = 0] = win.getSize();
    const [contentWidth = 0, contentHeight = 0] = win.getContentSize();
    return { outerWidth, outerHeight, contentWidth, contentHeight };
  });
  if (!settledWindow) throw new Error(`window closed after painting at ${wanted.width} × ${wanted.height}`);
  const settledViewport = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const windowMoved = settledWindow.outerWidth !== wanted.width
    || settledWindow.outerHeight !== wanted.height
    || settledWindow.contentWidth !== target.contentWidth
    || settledWindow.contentHeight !== target.contentHeight;
  const viewportMoved = Math.abs(settledViewport.width - settledWindow.contentWidth) > 1
    || Math.abs(settledViewport.height - settledWindow.contentHeight) > 1;
  if (windowMoved || viewportMoved) {
    throw new Error(
      `window or viewport moved after painting at ${wanted.width} × ${wanted.height} `
      + `(expected content ${target.contentWidth} × ${target.contentHeight}; `
      + `saw window ${settledWindow.outerWidth} × ${settledWindow.outerHeight}, `
      + `content ${settledWindow.contentWidth} × ${settledWindow.contentHeight}, `
      + `viewport ${settledViewport.width} × ${settledViewport.height})`,
    );
  }
}

async function measure(page: Page, running: ElectronApplication, screen: string): Promise<void> {
  for (const size of SIZES) {
    await resizeWindow(page, running, size);
    const faults = await faultsOn(page);
    const where = `${screen}, ${size.name} (${size.width} × ${size.height})`;
    console.log(`${faults.length ? "FAILED" : "ok"}: ${where}${faults.length ? `\n  ${faults.join("\n  ")}` : ""}`);
    if (faults.length) failures.push(where);
    report.push(`## ${where}`, "", ...(faults.length ? faults.map((fault) => `- ${fault}`) : ["- nothing found"]), "");
  }
}

failures.push(...await tourScreens(({ page, running, screen }) => measure(page, running, screen)));

const out = path.join(local, "layout");
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await writeFile(path.join(out, "faults.md"), `# The layout at each window size\n\n${report.join("\n")}`);
console.log(`every screen at every size: ${path.join(out, "faults.md")}`);
const moved = stillBehind();
if (moved) failures.push(moved);
if (failures.length) {
  console.error(`${failures.length} layout checks failed`);
  process.exit(1);
}
console.log("layout checks passed");
