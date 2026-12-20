/**
 * Checks the best take first as a person meets it (src/best-take-view.ts; its rules: src/best-take.ts),
 * on the stand-in engine, whose first take skips two of six lines and every take after sings them all (STAND_IN_SKIP_ONCE):
 *   - the first take shows at once, and the studio stays free while another take is made in the background;
 *   - once that one is heard, the panel says it sang more, a screen reader hears it, and a press plays it;
 *   - Make another take claims the take already on its way: done sooner than a whole take, nothing thrown away;
 *   - a new song calls off the take on its way: the song is made, and no take of the old one is added;
 *   - a first take with no singing is tried again, and the panel says why while it is; once a retry sings, no more.
 * Its pictures go in music/local/screens/ (check-best-take-*.png); it fails loudly, printing what the app said.
 *
 *   pnpm build && pnpm exec node scripts/check-best-take.ts
 */
import { rm } from "node:fs/promises";
import path from "node:path";
import { _electron as electron, type Page } from "playwright-core";
import { appFolder, electronEnvironment, electronProgram, watchFrontmost } from "./start.ts";
// Behind whatever the developer is doing: fails loudly if the app in front changed (start.ts › watchFrontmost).
const stillBehind = watchFrontmost();

const local = path.resolve(appFolder, "..", "local");
const MUSIC_SECONDS = 4; // a stand-in take, before its timing and hearing
// Six lines, so two skipped is a take that skipped lines, not one with little singing (over half unheard: hearing.py).
const LYRICS = "[Verse]\nOn the open road\nWith the windows down\nThe radio on\n[Chorus]\nSing it loud\nAll the way to town\nSing it loud";
const failures: string[] = [];

function check(passed: boolean, line: string): void {
  console.log(`${passed ? "ok" : "FAILED"}: ${line}`);
  if (!passed) failures.push(line);
}

const takeCount = (page: Page) => page.locator(".takes .take").count();
// What the studio's live region said, in order (studio-view.ts › announcer), as a screen reader would hear it.
const announced = (page: Page) => page.evaluate(() => (window as unknown as { announced: string[] }).announced);

/** The app on fresh data, its studio ready, with its live region listened to. */
async function launch(skip: string) {
  await rm(path.join(local, "app-data"), { recursive: true, force: true });
  await rm(path.join(local, "app-songs"), { recursive: true, force: true });
  const running = await electron.launch({ executablePath: electronProgram(), args: [appFolder],
    env: electronEnvironment({ STAND_IN_MUSIC_SECONDS: String(MUSIC_SECONDS), STAND_IN_LYRICS: LYRICS, STAND_IN_SKIP_LINE: skip, STAND_IN_SKIP_ONCE: "1" }) as Record<string, string> });
  const page = await running.firstWindow();
  page.on("console", (message) => said.push(message.text()));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForFunction(() => document.querySelector<HTMLButtonElement>('form.make button[type="submit"]')?.disabled === false, null, { timeout: 60_000 });
  await page.evaluate(() => {
    const heard: string[] = [];
    (window as unknown as { announced: string[] }).announced = heard;
    const region = document.querySelector('.visually-hidden[role="status"]')!;
    new MutationObserver(() => {
      if (region.textContent) heard.push(region.textContent);
    }).observe(region, { childList: true, characterData: true, subtree: true });
  });
  return { running, page };
}

const said: string[] = [];
let { running, page } = await launch("2,3");
try {
  const make = page.locator('form.make button[type="submit"]');
  await page.getByLabel("Describe your song").fill("an upbeat pop song about a summer road trip");
  await make.click();
  await page.getByRole("button", { name: "Make another take" }).waitFor({ timeout: 60_000 });
  await page.locator(".lyrics-row.not-sung").first().waitFor({ timeout: 60_000 }); // the first take, heard: two lines skipped

  // The extra take: made in the background while the studio stays free, and said so, then offered once heard.
  await page.locator(".best-take-making").waitFor({ timeout: 30_000 });
  check(await make.isEnabled() && await page.locator(".progress").isHidden(),
    `another take is made in the background, said so ("${(await page.locator(".best-take-making").innerText()).trim()}"), while the studio stays free`);
  const offer = page.locator(".best-take");
  await offer.waitFor({ timeout: 60_000 });
  const sentence = (await offer.innerText()).trim();
  check(/^Take 2 sings 2 more lines of the lyrics\./.test(sentence), `the panel says another take sang more: "${sentence}"`);
  const offerSaid = sentence.split("\n")[0]!;
  const heardOffer = offerSaid.length > 0 && await page.waitForFunction(
    (expected) => ((window as unknown as { announced?: string[] }).announced ?? []).join(" ").includes(expected),
    offerSaid,
    { timeout: 10_000 },
  ).then(() => true, () => false);
  const heard = await announced(page);
  // Read in order, apart or together: the stand-in hears at once, so they often come within the region's moment.
  const read = heard.join(" ");
  const readyAt = read.indexOf("Take 2 is ready.");
  const offerAt = read.indexOf(offerSaid);
  check(heardOffer && readyAt !== -1 && offerAt !== -1 && readyAt < offerAt,
    `a screen reader hears the take ready, then the offer: ${JSON.stringify(heard)}${heardOffer ? "" : " (timed out waiting for offer announcement)"}`);
  check(await takeCount(page) === 2, "both takes stay in the take list");
  await page.screenshot({ path: path.join(local, "screens", "check-best-take-offer.png") });
  await offer.getByRole("button", { name: "Play take 2" }).click();
  await page.locator('.take[aria-pressed="true"]').filter({ hasText: "2" }).waitFor();
  check(await offer.count() === 0 && await page.locator(".lyrics-row.not-sung").count() === 0, "a press plays take 2, every line sung, and the offer goes");

  // Make another take, with a take already on its way (a quick take allows two): claimed, not made again.
  await page.locator(".best-take-making").waitFor({ timeout: 30_000 });
  const pressed = Date.now();
  await page.getByRole("button", { name: "Make another take" }).click();
  await page.locator(".progress").waitFor({ state: "visible" });
  const claimedLine = (await page.locator(".progress").innerText()).trim();
  check(claimedLine.startsWith("Your next take is on its way") || /\d+%/.test(claimedLine), `the press claims the take on its way: "${claimedLine}"`);
  await page.waitForFunction(() => !document.querySelector<HTMLButtonElement>('form.make button[type="submit"]')?.disabled, null, { timeout: 60_000 });
  const claimedIn = (Date.now() - pressed) / 1000;
  check(await takeCount(page) === 3 && await page.locator('.take[aria-pressed="true"]').innerText() === "3",
    `Make another take claims the take on its way: take 3 shown, ${claimedIn.toFixed(1)} s after the press`);

  // A new song while the next extra take is on its way: called off at once, the song made, no take of the old one added.
  await page.locator(".best-take-making").waitFor({ timeout: 30_000 }); // take 3 heard: its own extra take is on its way
  await page.getByLabel("Describe your song").fill("a slow acoustic ballad about coming home");
  await make.click();
  await page.waitForFunction(() => document.querySelector<HTMLButtonElement>('form.make button[type="submit"]')?.disabled === true);
  await page.waitForFunction(() => !document.querySelector<HTMLButtonElement>('form.make button[type="submit"]')?.disabled, null, { timeout: 90_000 });
  const songs = await page.evaluate(async () => (await window.music.songs()).map((song) => ({ title: song.title, key: song.songKey })));
  const roadTrip = songs.filter((song) => song.key === songs.at(-1)?.key).length;
  check(songs.length === 4 && roadTrip === 3, `a new song calls off the take on its way: ${songs.length} takes in all, the first song's still ${roadTrip}`);

  // A first take with no singing at all: tried again while the panel says why, then the take that sang offered as clearer.
  await running.close();
  ({ running, page } = await launch("all"));
  await page.getByLabel("Describe your song").fill("a slow acoustic ballad about coming home");
  await page.locator('form.make button[type="submit"]').click();
  const retrying = page.locator(".best-take-making");
  await retrying.waitFor({ timeout: 60_000 });
  check((await retrying.innerText()).trim() === "The first try's singing was hard to make out; trying again…", `a take with no singing is tried again, said so: "${(await retrying.innerText()).trim()}"`);
  await page.locator(".best-take").waitFor({ timeout: 60_000 });
  check(/^Take 2 has clearer singing\./.test(await page.locator(".best-take").innerText()), `then the take that sang is offered: "${(await page.locator(".best-take").innerText()).trim()}"`);
  // a wait that proves something doesn't happen: wait past another retry's duration to confirm no third take starts
  await page.waitForTimeout((MUSIC_SECONDS + 4) * 1000);
  check(await takeCount(page) === 2 && await page.locator(".best-take-making").count() === 0, "a retry that sang ends the guard: no third take is made");
} catch (error) {
  failures.push(String(error));
  console.error(`${String(error)}\n--- the app said:\n${said.join("\n") || "(nothing)"}`);
} finally {
  await running.close();
}
const moved = stillBehind();
if (moved) failures.push(moved);
if (failures.length) {
  console.error(`${failures.length} best-take checks failed`);
  process.exit(1);
}
console.log("best-take checks passed");
