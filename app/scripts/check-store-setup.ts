/**
 * The Microsoft Store copy's setup gets past uv's Python, on GitHub's Windows machine, before every Store release
 * (.github/workflows/windows-store.yml). Until 0.1.48 every Store copy stopped there, as Windows redirected
 * its data folder and uv's Python link pointed nowhere (electron/microsoft-store.ts), and no check pressed Set up.
 * The workflow installs a test-signed copy and starts it with its package's identity, so Windows treats it as the
 * Store's, with Chromium's debugging port open. This presses Set up through the page. The machine has no graphics
 * card, so install.py refusing the computer proves it ran on uv's Python; setup failing before that is the fault.
 *
 *   node scripts/check-store-setup.ts <port>
 */
import { chromium } from "playwright-core";

const port = Number(process.argv[2]);
if (!Number.isInteger(port)) throw new Error("usage: node scripts/check-store-setup.ts <the copy's debugging port>");

const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 60_000 });
try {
  const page = browser.contexts()[0]?.pages()[0];
  if (!page) throw new Error("STORE_SETUP_NO_WINDOW: the Store copy opened no window");
  await page.getByRole("button", { name: "Set up" }).click({ timeout: 60_000 });
  const refused = page.getByText("can't make songs yet");
  const failed = page.locator(".setup h1").filter({ hasText: /didn't finish/ });
  // Python is about 30 MB, then install.py checks the computer at once. Its refusal shows under the same "Setup didn't
  // finish" heading as a failure, so both can be on screen: wait for either, and the refusal decides (0.1.48's first run
  // passed setup and failed this check on its own strict-mode locator, 2026-12-01).
  await refused.or(failed).first().waitFor({ timeout: 300_000 });
  const said = (await page.locator(".setup").innerText()).split("\n").filter((line) => line.trim()).slice(0, 3).join(" | ");
  if (!(await refused.isVisible())) throw new Error(`STORE_SETUP_FAILED: setup stopped before install.py checked the computer: ${said}`);
  console.log(`setup ran install.py on uv's Python, which refused this machine as it should: ${said}`);
} finally {
  await browser.close();
}
