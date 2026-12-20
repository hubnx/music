/**
 * Checks a failure's report as a person meets it, on the stand-in engine
 * whose music always fails (STAND_IN_FAIL_MUSIC): one failure says only what went wrong; a second in a row offers a
 * report, saying first what it carries and that nothing goes until Send; the press opens the form with the failure
 * begun and the details, with the log's end, shown and ticked; nothing is sent. Its pictures, at a phone's width and
 * a laptop's, light and dark, go in music/local/screens/ (9-failure-report-*.png); it fails loudly.
 *
 *   pnpm build && pnpm exec node scripts/check-failure-report.ts
 */
import { rm } from "node:fs/promises";
import path from "node:path";
import { _electron as electron } from "playwright-core";
import { appFolder, electronEnvironment, electronProgram, watchFrontmost } from "./start.ts";
// Behind whatever the developer is doing: fails loudly if the app in front changed (start.ts › watchFrontmost).
const stillBehind = watchFrontmost();

const local = path.resolve(appFolder, "..", "local");
const failures: string[] = [];

function check(passed: boolean, line: string): void {
  console.log(`${passed ? "ok" : "FAILED"}: ${line}`);
  if (!passed) failures.push(line);
}

await rm(path.join(local, "app-data"), { recursive: true, force: true });
await rm(path.join(local, "app-songs"), { recursive: true, force: true });
const running = await electron.launch({ executablePath: electronProgram(), args: [appFolder],
  env: electronEnvironment({ STAND_IN_MUSIC_SECONDS: "1", STAND_IN_FAIL_MUSIC: "1" }) as Record<string, string> });
const said: string[] = [];
const page = await running.firstWindow();
page.on("console", (message) => said.push(message.text()));
try {
  const make = page.locator('form.make button[type="submit"]');
  await page.waitForFunction(() => document.querySelector<HTMLButtonElement>('form.make button[type="submit"]')?.disabled === false, null, { timeout: 60_000 });
  const offer = page.locator(".failure-offer");
  const fail = async () => {
    await page.getByLabel("Describe your song").fill("an upbeat pop song about a summer road trip");
    await make.click();
    await page.waitForFunction(() => document.querySelector(".form-message")?.textContent?.includes("couldn't be made"), null, { timeout: 60_000 });
  };
  await fail();
  check(await offer.isHidden(), "one failure says what went wrong, and offers no report yet");
  await fail();
  await offer.waitFor({ timeout: 10_000 });
  const offered = (await offer.innerText()).trim();
  check(/twice in a row/.test(offered) && /Nothing goes until you press Send/.test(offered), `a second in a row offers a report, saying what it carries first: "${offered.split("\n")[0]}"`);
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await running.evaluate(({ nativeTheme }, chosen) => { nativeTheme.themeSource = chosen; }, theme);
    for (const [name, width, height] of [["small", 400, 640], ["laptop", 1280, 800]] as const) {
      await running.evaluate(({ BrowserWindow }, size) => { BrowserWindow.getAllWindows()[0]?.setSize(size.width, size.height); }, { width, height });
      await page.waitForTimeout(250);
      await offer.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(local, "screens", `9-failure-report-${name}-${theme}.png`) });
    }
  }
  await offer.getByRole("button", { name: "Send a report" }).click();
  const dialog = page.locator("#feedback");
  await dialog.locator(".feedback-details").waitFor({ timeout: 10_000 });
  check(await dialog.locator("#feedback-picture").count() === 0, "a failure report offers no picture");
  const message = await page.locator("#feedback-message").inputValue();
  check(/couldn't be made/.test(message) && await page.locator("#feedback-details").isChecked(),
    `the press opens the form with the failure begun ("${message.trim()}") and the details ticked`);
  check(/log/i.test(await dialog.locator(".feedback-details").innerText()), "the details shown include the end of the app's log");
  await page.screenshot({ path: path.join(local, "screens", "9-failure-report-form.png") });
  await page.keyboard.press("Escape"); // nothing sent
} catch (error) {
  failures.push(String(error));
  console.error(`${String(error)}\n--- the app said:\n${said.join("\n") || "(nothing)"}`);
} finally {
  await running.close();
}
const moved = stillBehind();
if (moved) failures.push(moved);
if (failures.length) {
  console.error(`${failures.length} failure-report checks failed`);
  process.exit(1);
}
console.log("failure-report checks passed");
