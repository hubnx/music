/**
 * Checks Fix this line as a person meets it (the window's side: src/line-fix-view.ts; the engine's:
 * engine/music_engine/line_fix.py), on the stand-in engine with full-length
 * songs whose second line comes back as the chorus's last. The stand-in recognizer hears nothing of a take it didn't
 * make, so a copy laid in is never heard and the honest answer is the one checked here; a copy that passes is checked
 * on synthetic songs by engine/tests/test_line_fix.py.
 * - Only a skipped line the take sings elsewhere offers Fix this line; another skipped line keeps its mark alone; the
 *   notice above says what the screen offers.
 * - A press says "Fixing from the song's own singing…" with Cancel beneath the line, the mark not moving; Cancel stops
 *   it at once and the button comes back.
 * - Pressed again, it ends with one honest answer, and the button leaves the line.
 * - A part none of whose lines were sung says so once, under its name, and offers no button.
 * - With the engine's timing failed, the hearing times only the lines it heard: a skipped line offers no button.
 * - A take the hearing couldn't follow (over half its lines unheard) says so above the lyrics, with no marks or button,
 *   and lights the lines it heard: where the engine's timing failed only those light, else every line by its timing.
 * - The lines offered, asked and fixed are counted for Send just my numbers.
 * Pictures of the lyrics at a phone's, a tablet's and a desktop's width, light and dark, in music/local/screens/
 * (12-line-fix-*.png); it fails loudly.
 *
 *   pnpm build && pnpm exec node scripts/check-line-fix.ts
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ElectronApplication, Page } from "playwright-core";
import { APP_NAME, type LineFixCounts } from "../src/shared/app-api.ts";
import { appWithSong } from "./stand-in-song.ts";
import { appFolder, watchFrontmost } from "./start.ts";
// Behind whatever the developer is doing: fails loudly if the app in front changed (start.ts › watchFrontmost).
const stillBehind = watchFrontmost();

const local = path.resolve(appFolder, "..", "local");
const screens = path.join(local, "screens");
const failures: string[] = [];
const said: string[] = [];
const SIZES = [{ name: "phone", width: 400, height: 760 }, { name: "tablet", width: 760, height: 900 }, { name: "desktop", width: 1280, height: 800 }];

function check(passed: boolean, line: string): void {
  console.log(`${passed ? "ok" : "FAILED"}: ${line}`);
  if (!passed) failures.push(line);
}

/** The lyrics at each width and in each theme, the first marked line in the middle of the view: the window's own fold
 * hides them. The lyrics are drawn again as a fix answers, so a picture caught mid-redraw is taken again. */
async function pictures(app: ElectronApplication, page: Page, name: string): Promise<void> {
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await app.evaluate(({ nativeTheme }, chosen) => { nativeTheme.themeSource = chosen; }, theme);
    for (const size of SIZES) {
      await app.evaluate(({ BrowserWindow }, wanted) => { BrowserWindow.getAllWindows()[0]?.setSize(wanted.width, wanted.height); }, size);
      await page.waitForTimeout(250);
      for (let attempt = 1; ; attempt++) {
        try {
          await page.evaluate(() => document.querySelector(".lyrics-row.not-sung")?.scrollIntoView({ block: "center" }));
          await page.locator(".lyrics-area").screenshot({ path: path.join(screens, `12-line-fix-${name}-${size.name}-${theme}.png`) });
          break;
        } catch (error) {
          if (attempt >= 3 || !String(error).includes("not attached")) throw error;
        }
      }
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
  await app.evaluate(({ BrowserWindow, nativeTheme }) => {
    nativeTheme.themeSource = "system";
    BrowserWindow.getAllWindows()[0]?.setSize(1280, 800);
  });
}

// Line 2 comes back as the chorus's last line; line 3 is sung nowhere else.
const LYRICS = "[Verse]\nOn the open road\nWith the windows down\nThe radio on\n[Chorus]\nSing it loud\nWith the windows down";
// Each fix waits 12 s before it starts (engine/tests/stand_in/sitecustomize.py), so it can be seen at work and canceled:
// the cheapest tests first, a press on the stand-in's sample answers too fast to catch.
const SLOW_HEARING = { STAND_IN_FIX_SECONDS: "12" };

let { app, window: studio } = await appWithSong(LYRICS, said, path.join(screens, "12-line-fix-failed.png"), { STAND_IN_SKIP_LINE: "2,3", ...SLOW_HEARING });
try {
  const rows = studio.locator(".lyrics-row.not-sung");
  await rows.nth(1).waitFor({ timeout: 60_000 });
  const fixable = studio.locator(".lyrics-row-group").filter({ hasText: "With the windows down" });
  const fix = fixable.getByRole("button", { name: "Fix this line" });
  check(await fix.count() === 1 && await studio.getByRole("button", { name: "Fix this line" }).count() === 1,
    "only the skipped line the take sings elsewhere offers Fix this line; \"The radio on\" keeps its mark alone");
  check(await studio.getByText("Fix this line puts back those the song sings elsewhere").count() === 1, "the notice says what the screen offers");
  await pictures(app, studio, "offer");

  // Pressed and canceled at once: stopped, and the button back; the mark stayed at its row's edge throughout.
  const markAtEdge = async () => {
    const [mark, row] = [await fixable.locator(".line-mark").boundingBox(), await fixable.locator(".lyrics-row").boundingBox()];
    return mark !== null && row !== null && Math.abs(mark.x + mark.width - (row.x + row.width)) < 1 && Math.abs(mark.y - row.y) < row.height;
  };
  const atEdgeBefore = await markAtEdge();
  await fix.click();
  await fixable.getByText("Fixing from the song's own singing…").waitFor({ timeout: 30_000 });
  check(atEdgeBefore && await markAtEdge(), "while it fixes, the progress and Cancel sit beneath the line and the Not sung mark stays at its row's edge");
  await pictures(app, studio, "fixing");
  await fixable.getByRole("button", { name: "Cancel" }).click();
  await fixable.getByRole("button", { name: "Fix this line" }).waitFor({ timeout: 60_000 });
  check(await fixable.getByText("Fixing from").count() === 0, "Cancel stops it, and Fix this line is offered again");

  // Pressed again and left: one honest answer, and the button gone from the line.
  const before = await studio.evaluate(async () => (await window.music.songs()).length);
  await fixable.getByRole("button", { name: "Fix this line" }).click();
  await fixable.getByText("Couldn't fix this line naturally from the song's own singing").waitFor({ timeout: 120_000 });
  check(await fixable.getByRole("button", { name: "Fix this line" }).count() === 0, "with no copy heard in place it says so once, and offers no second press");
  // No line shows the button now (one answered, the other sung nowhere else): the notice no longer promises it.
  check(await studio.getByText("Fix this line puts").count() === 0 && await studio.getByText("Another take sings the whole song afresh").count() === 1,
    "with no button left, the notice falls back to another take or Redo");
  // The answer is kept with the take, so a restart doesn't offer the button again.
  // (the best take first's own take skips the line too, and isn't the one asked about)
  const kept = await studio.evaluate(async () => (await window.music.songs()).map((song) => song.notFixedLines).filter((lines) => lines.length));
  check(JSON.stringify(kept) === "[[1]]", `the answer kept with the take asked about, and no other: ${JSON.stringify(kept)}`);
  const takes = await studio.evaluate(async () => (await window.music.songs()).length);
  check(takes === before, `nothing filed: ${takes} takes in the library, as before the fix`);
  await pictures(app, studio, "not-fixed");

  const counts = JSON.parse(await readFile(path.join(local, "app-data", "settings.json"), "utf8")) as { lineFix?: LineFixCounts };
  check(counts.lineFix?.offered === 1 && counts.lineFix.asked === 2 && counts.lineFix.fixed === 0, `counted for Send just my numbers: ${JSON.stringify(counts.lineFix)}`);
} catch (error) {
  failures.push(String(error));
  await studio.screenshot({ path: path.join(screens, "12-line-fix-failed.png") }).catch(() => undefined);
  console.error(`${String(error)}\n--- the window showed:\n${(await studio.locator("body").innerText().catch(() => "")).slice(0, 3000)}\n--- the app said:\n${said.join("\n")}`);
} finally {
  await app.close();
}

// The chorus none of whose lines were sung: said once under its name, no button, though its last line is sung earlier.
({ app, window: studio } = await appWithSong(LYRICS, said, path.join(screens, "12-line-fix-failed.png"), { STAND_IN_SKIP_LINE: "4,5" }));
try {
  await studio.locator(".lyrics-row.not-sung").nth(1).waitFor({ timeout: 60_000 });
  const note = studio.locator(".lyrics-part-group").filter({ hasText: "This whole part wasn't sung" });
  check(await note.count() === 1 && await note.innerText().then((text) => /chorus/i.test(text)), "a whole unsung part is said once, under its own name");
  check(await studio.getByRole("button", { name: "Fix this line" }).count() === 0, "and no line of it offers Fix this line");
  check(await studio.getByText("Another take sings the whole song afresh").count() === 1, "the notice offers what the screen does: another take or Redo");
  await pictures(app, studio, "whole-part");
} catch (error) {
  failures.push(String(error));
  console.error(`${String(error)}\n--- the window showed:\n${(await studio.locator("body").innerText().catch(() => "")).slice(0, 3000)}`);
} finally {
  await app.close();
}

// The engine's timing failed, as on every song of the 8 GB release gate (2026-11-18): the hearing times the lines it heard,
// never a skipped one, so no line offers the button, which would have no gap to lay a copy over (sung-elsewhere.ts).
({ app, window: studio } = await appWithSong(LYRICS, said, path.join(screens, "12-line-fix-failed.png"), { STAND_IN_SKIP_LINE: "2,3", STAND_IN_FAIL_TIMING: "1" }));
try {
  await studio.locator(".lyrics-row.not-sung").nth(1).waitFor({ timeout: 60_000 });
  check(await studio.getByRole("button", { name: "Fix this line" }).count() === 0,
    "with the engine's timing failed, a skipped line the take sings elsewhere offers no Fix this line: it has no time of its own");
  check(await studio.getByText("Another take sings the whole song afresh").count() === 1, "and the notice offers another take or Redo");
} catch (error) {
  failures.push(String(error));
  console.error(`${String(error)}\n--- the window showed:\n${(await studio.locator("body").innerText().catch(() => "")).slice(0, 3000)}`);
} finally {
  await app.close();
}

// A take the hearing couldn't follow: three of its five lines unheard, so the guard marks none (hearing.py), every take
// alike, so no take is offered over it. Once silent; now said, with the words for whether its lines light (music
// assistant, 2026-11-18).
for (const [name, timing, wording, lit] of [
  ["unheard-untimed", { STAND_IN_FAIL_TIMING: "1" }, "so only the lines it heard light up", "some"],
  ["unheard-timed", {}, "so it can't tell which lines weren't sung", "all"],
] as const) {
  ({ app, window: studio } = await appWithSong(LYRICS, said, path.join(screens, "12-line-fix-failed.png"), { STAND_IN_SKIP_LINE: "1,2,3", ...timing }));
  try {
    const note = studio.getByText(`${APP_NAME} couldn't follow most of the words in this take`);
    await note.waitFor({ timeout: 60_000 });
    check(await note.innerText().then((text) => text.includes(wording) && text.includes("Another take may sing them more clearly")),
      `${name}: a take the hearing couldn't follow says so above the lyrics ("${wording}")`);
    check(await studio.locator(".lyrics-row.not-sung").count() === 0 && await studio.getByRole("button", { name: "Fix this line" }).count() === 0,
      `${name}: and marks no line Not sung, offering no Fix this line`);
    // Five lines to sing; the stand-in sings the last two, so where the engine's timing failed only those it heard light.
    const timed = await studio.locator(".lyrics-line.timed").count();
    check(lit === "all" ? timed === 5 : timed > 0 && timed < 5, `${name}: ${lit === "all" ? "every line lights, by the engine's timing" : "the lines it heard light, and only those"} (${timed} of 5)`);
    await pictures(app, studio, name);
  } catch (error) {
    failures.push(String(error));
    console.error(`${String(error)}\n--- the window showed:\n${(await studio.locator("body").innerText().catch(() => "")).slice(0, 3000)}`);
  } finally {
    await app.close();
  }
}

const moved = stillBehind();
if (moved) failures.push(moved);
if (failures.length) {
  console.error(`${failures.length} line-fix checks failed`);
  process.exit(1);
}
console.log("line-fix checks passed");
