/**
 * Drives the built app on the stand-in engine as a person would, and checks what each action does:
 * the main button answering the mouse and giving under a press, the progress bar gliding rather than
 * stepping, a song as long as asked, the player seeking and staying there, a pressed lyric line
 * playing from it, another take switched to at the same moment, the player bar seeking and staying at the foot,
 * a part pressed, the list searched, a saved MP3. Screenshots show how screens look;
 * this shows they work and feel alive (a laptop test, 2026-11-04: a player that couldn't
 * seek, "buttons… sluggish", a stiff bar). Fails loudly.
 *
 *   pnpm build && pnpm exec node scripts/check-app.ts
 */
import { readFile, rm } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { _electron as electron, type Locator, type Page } from "playwright-core";
import { APP_NAME, songUrl, type Song, type SongProgress } from "../src/shared/app-api.ts";
import { words } from "../src/words.ts";
import { hearingReady, requestedTake, type Action, type Press, type Take } from "./walkthrough-take.ts";
import { appFolder, electronEnvironment, electronProgram, watchFrontmost } from "./start.ts";
import { LIT_LATER_SECONDS } from "../src/lyric-lines.ts";
// Behind whatever the developer is doing: fails loudly if the app in front changed (start.ts › watchFrontmost).
const stillBehind = watchFrontmost();

const local = path.resolve(appFolder, "..", "local");
const failures: string[] = [];

function check(passed: boolean, what: string): void {
  console.log(`${passed ? "ok" : "FAILED"}: ${what}`);
  if (!passed) failures.push(what);
}

/** Where the player is once a seek has settled: a player that can't seek lands back at the start a
 * moment later. A player that never says it has sought fails after 10 s rather than hang. */
async function seek(audio: Locator, to: number): Promise<number> {
  return audio.evaluate(async (element: HTMLAudioElement, seconds) => {
    await new Promise((resolve, reject) => {
      setTimeout(() => reject(new Error("the player never finished seeking")), 10_000);
      element.addEventListener("seeked", resolve, { once: true });
      element.currentTime = seconds;
    });
    await new Promise((resolve) => setTimeout(resolve, 600));
    return element.currentTime;
  }, to);
}

async function loaded(audio: Locator): Promise<number> {
  return audio.evaluate((element: HTMLAudioElement) => new Promise<number>((resolve, reject) => {
    setTimeout(() => reject(new Error("the player never loaded the song")), 10_000);
    if (element.readyState >= 1) resolve(element.duration);
    else element.addEventListener("loadedmetadata", () => resolve(element.duration), { once: true });
  }));
}

async function trackTakes(page: Page) {
  const history = await page.evaluateHandle(() => {
    const events: SongProgress[] = [];
    const unsubscribe = window.music.onSongProgress((event) => {
      if (event.state !== "music" && event.state !== "timed") events.push(event);
    });
    return { events, unsubscribe, src: () => document.querySelector(".player-bar audio")?.getAttribute("src") ?? null };
  });

  async function beforePress(source: Song | null, action: Action): Promise<Press> {
    const { src, offset } = await history.evaluate((log) => ({ src: log.src(), offset: log.events.length }));
    const expected = source && songUrl(source.id);
    if (src !== expected) throw new Error(`Wrong source for ${action.kind}: expected ${expected}, playing ${src}`);
    return { source, action, offset };
  }

  // A hearing carries all the song's lines. Bring each event across only once.
  const events: SongProgress[] = [];
  async function waitFor<Result>(what: string, read: (src: string | null) => Promise<Result | undefined>): Promise<Result> {
    const deadline = Date.now() + 180_000;
    for (;;) {
      const { updates, src, error } = await history.evaluate((log, offset) => ({
        updates: log.events.slice(offset), src: log.src(), error: document.querySelector("form.make .form-message")?.textContent,
      }), events.length);
      events.push(...updates);
      const result = await read(src);
      if (result) return result;
      if (error || Date.now() >= deadline) {
        const seen = events.map((event) => [event.songId, event.state, "song" in event ? event.song.id : "error" in event ? event.error : ""]);
        throw new Error(`Waiting for ${what}: ${error || "timed out"}, playing ${src}, progress ${JSON.stringify(seen)}`);
      }
      await page.waitForTimeout(100);
    }
  }

  const selected = (press: Press) => waitFor(`${press.action.kind} from ${press.source?.id ?? "empty library"}`, async (src) => {
    if (!src || (press.source && src === songUrl(press.source.id))) return;
    return requestedTake(press, events, src, await page.evaluate(() => window.music.songs()));
  });

  const heard = (take: Take) => waitFor(`hearing ${take.requestId} (${take.song.id})`, async (src) => {
    if (src !== songUrl(take.song.id) || !hearingReady(take, events)) return;
    if (take.song.instrumental) return take.song;
    const song = await page.evaluate(async (id) => (await window.music.songs()).find((record) => record.id === id), take.song.id);
    if (song?.heard?.length) return song;
  });

  async function makeSong(source: Song, { instrumental }: { instrumental: boolean }) {
    const press = await beforePress(source, { kind: "new", instrumental });
    await page.locator('form.make button[type="submit"]').click();
    return selected(press);
  }

  return { beforePress, selected, heard, makeSong, unsubscribe: () => history.evaluate((log) => log.unsubscribe()) };
}

/** Samples the progress bar's rendered width and engine-reported percent while a song is made. Paces subsequent
 * reads before sampling so there is no trailing sleep, and reports timing and counts for both slow and fast runs. */
async function sampleProgressBar(
  page: Page,
  { samples = 30, intervalMs = 100 }: { readonly samples?: number; readonly intervalMs?: number } = {},
): Promise<{ widths: number[]; percents: Set<string>; elapsedMs: number; readCount: number; waitingCount: number; hiddenCount: number }> {
  const widths: number[] = [];
  const percents = new Set<string>();
  const started = Date.now();
  let readCount = 0;
  let waitingCount = 0;
  let hiddenCount = 0;
  let seenVisible = false;
  for (let sample = 0; sample < samples; sample++) {
    if (sample > 0) await page.waitForTimeout(intervalMs);
    const bar = await page.locator(".bar").evaluate((element) => {
      const progress = element.closest(".progress");
      const hidden = progress instanceof HTMLElement ? progress.hidden : false;
      return {
        hidden,
        waiting: element.classList.contains("waiting"),
        width: element.querySelector(".bar-fill")!.getBoundingClientRect().width,
        percent: element.getAttribute("aria-valuenow"),
      };
    });
    readCount++;
    if (bar.hidden) {
      hiddenCount++;
      if (seenVisible) break;
      continue;
    }
    seenVisible = true;
    if (bar.waiting) waitingCount++;
    else widths.push(Math.round(bar.width));
    if (bar.percent !== null && Number(bar.percent) < 75) percents.add(bar.percent);
  }
  return { widths, percents, elapsedMs: Date.now() - started, readCount, waitingCount, hiddenCount };
}

await rm(path.join(local, "app-data"), { recursive: true, force: true });
await rm(path.join(local, "app-songs"), { recursive: true, force: true });
const running = await electron.launch({
  executablePath: electronProgram(), args: [appFolder],
  env: electronEnvironment({ STAND_IN_FULL_LENGTH: "1", STAND_IN_MUSIC_SECONDS: "4", STAND_IN_SKIP_LINE: "1", STAND_IN_REPEAT_LINES: "2" }) as Record<string, string>,
});
const page = await running.firstWindow();
// What the app says while it runs, printed when something fails.
const said: string[] = [];
for (const stream of [running.process().stdout, running.process().stderr]) stream?.on("data", (chunk: Buffer) => said.push(chunk.toString()));
page.on("console", (message) => said.push(`window ${message.type()}: ${message.text()}`));
page.on("pageerror", (error) => said.push(`window error: ${error.message}`));
let unsubscribe: (() => Promise<void>) | undefined;
try {
  await page.getByRole("heading", { name: "Make a song" }).waitFor({ timeout: 60_000 });
  const takes = await trackTakes(page);
  unsubscribe = takes.unsubscribe;
  // A style chip fills the next of its ideas each press (docs/features/making-songs.md).
  const chip = page.getByRole("button", { name: "Upbeat pop" });
  const ideaBox = page.getByLabel("Describe your song");
  await chip.click();
  const firstIdea = await ideaBox.inputValue();
  await chip.click();
  const secondIdea = await ideaBox.inputValue();
  check(/pop/.test(firstIdea) && /pop/.test(secondIdea) && firstIdea !== secondIdea,
    `a style chip fills a different idea each press: "${firstIdea}", then "${secondIdea}"`);
  await ideaBox.fill("an upbeat pop song about a summer road trip");
  const make = page.getByRole("button", { name: "Make song" });
  // The studio opens while the models load (Getting ready…): wait for them, as a press then would.
  await page.waitForFunction(() => !document.querySelector<HTMLButtonElement>('form.make button[type="submit"]')?.disabled);
  const firstPress = await takes.beforePress(null, { kind: "new", instrumental: false });
  const resting = await make.evaluate((element) => getComputedStyle(element).backgroundColor);
  const makeHandle = await make.elementHandle();
  if (!makeHandle) throw new Error("Make song button was not attached");
  try {
    await make.hover();
    const changed = await page.waitForFunction(
      ({ button, before }) => getComputedStyle(button).backgroundColor !== before,
      { button: makeHandle, before: resting },
      { timeout: 3000 },
    ).then(() => true, () => false);
    const hovered = await make.evaluate((element) => getComputedStyle(element).backgroundColor);
    check(changed && resting !== hovered, `Make song answers the mouse: ${resting} under it ${hovered}${changed ? "" : " (timed out after 3 s)"}`);
    await page.mouse.down();
    // Waited for rather than sampled at a moment: at background priority (taskpolicy -b, the shared Mac's rule) the
    // press's transition runs late, and a fixed 150 ms read it at rest (2026-11-14).
    const scaled = await page.waitForFunction((button) => new DOMMatrix(getComputedStyle(button).transform).a < 1, makeHandle, { timeout: 3000 })
      .then(() => true, () => false);
    const pressed = await make.evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).a);
    check(scaled && pressed < 1, `Make song gives under a press: scaled to ${pressed.toFixed(3)}`);
  } finally {
    await makeHandle.dispose();
  }
  await page.mouse.up(); // the click that makes the song
  // The bar every tenth of a second: its width, and the engine's own percent. While it sweeps (no
  // measure yet), the width is the slice's, not progress. The width alone would glide between stage
  // jumps; the percent moving within the music stage shows the engine paces it (pace.py).
  const { widths, percents, elapsedMs, readCount, waitingCount, hiddenCount } = await sampleProgressBar(page);
  const elapsed = `${(elapsedMs / 1000).toFixed(1)} s`;
  const samplingSummary = `${readCount} samples in ${elapsed}, ${waitingCount} waiting, ${hiddenCount} hidden`;
  check(new Set(widths).size >= 8, `the progress bar glides: ${new Set(widths).size} different widths (${samplingSummary}; widths: ${widths.join(" ")})`);
  check(percents.size >= 3, `the engine paces the music stage: ${[...percents].join(", ")} % (${samplingSummary})`);
  check(!widths.slice(1).some((width, index) => width < widths[index]! - 2), `the progress bar never runs back (${samplingSummary}; widths: ${widths.join(" ")})`);
  const original = await takes.selected(firstPress);
  await page.getByRole("button", { name: "Make another take" }).waitFor({ timeout: 60_000 });

  const audio = page.locator(".player-bar audio");
  const duration = await loaded(audio);
  check(duration > 120, `the song is as long as asked: ${duration.toFixed(1)} s`);
  const landed = await seek(audio, duration * 0.6);
  check(Math.abs(landed - duration * 0.6) < 1, `the player seeks into the song and stays: asked ${(duration * 0.6).toFixed(1)} s, at ${landed.toFixed(1)} s`);
  const ranged = await page.evaluate(async (address) => {
    const response = await fetch(address!, { headers: { Range: "bytes=100-199" } });
    return { status: response.status, bytes: (await response.arrayBuffer()).byteLength };
  }, await audio.getAttribute("src"));
  check(ranged.status === 206 && ranged.bytes === 100, `song:// answers a byte range: ${ranged.status}, ${ranged.bytes} bytes`);

  // The lines come once timed, after the song (song_lines), pressable then; then, in an idle moment, the
  // engine hears the filed take (docs/features/lyrics.md › every take checked). The stand-in recognizer
  // leaves the first line out, so it's marked as not sung, and sings the last two once more at the end, as a
  // singer goes back to a chorus (a repeat shorter than about five words reads as noise: lyrics_heard.py).
  await page.locator(".lyrics-line.timed").first().waitFor({ timeout: 30_000 });
  const firstTake = await takes.heard(original);
  const notSung = page.locator(".lyrics-row.not-sung");
  await notSung.first().waitFor({ timeout: 60_000 });
  const firstLine = firstTake.lines![0]!.text;
  check((await notSung.count()) === 1 && (await notSung.first().innerText()).startsWith(firstLine),
    `a line the singer skipped is marked: "${firstLine}" shows ${await notSung.first().locator(".line-mark").innerText()}`);
  const sungAgain = page.locator(".lyrics-row.sung-again");
  const last = firstTake.heard!.at(-1)!;
  check((await sungAgain.count()) === 2 && last.passes.length === 2,
    `the lines sung again are marked: ${await sungAgain.count()} lines show ${await sungAgain.first().locator(".line-mark").innerText()}`);

  // A line pressed plays from when it's first sung; and the lit line follows the singing back to it.
  const lastLine = page.locator(".lyrics-line.timed").last();
  await lastLine.click();
  const fromLine = await audio.evaluate(async (element: HTMLAudioElement) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    return element.currentTime;
  });
  const [firstPass, secondPass] = [last.passes[0]!, last.passes[1]!];
  check(fromLine >= firstPass.start && fromLine < firstPass.start + 2,
    `a pressed line plays from where it's first sung: "${last.text}" at ${firstPass.start} s, playing at ${fromLine.toFixed(1)} s`);
  // Lines light LIT_LATER_SECONDS after the hearing places them (lyric-lines.ts: both timings lit early against people's labels).
  await seek(audio, secondPass.start + LIT_LATER_SECONDS + 0.2);
  check(await lastLine.evaluate((element) => element.classList.contains("now-sung")),
    `the lit line follows a part sung again: "${last.text}" lit the second time it's sung, at ${secondPass.start} s and ${LIT_LATER_SECONDS} s later`);

  const another = await takes.beforePress(firstTake, { kind: "another" });
  await page.getByRole("button", { name: "Make another take" }).click();
  const claimed = await takes.selected(another);
  await page.getByRole("group", { name: "Takes" }).waitFor({ timeout: 60_000 });
  await page.getByRole("button", { name: "Make another take" }).waitFor({ timeout: 60_000 });
  await loaded(audio);
  await takes.heard(claimed);
  const at = await seek(audio, 45);
  await page.getByRole("button", { name: /^Take 1/ }).click();
  await loaded(audio);
  check((await audio.getAttribute("src")) === songUrl(firstTake.id), "pressing Take 1 plays take 1");
  const resumed = await audio.evaluate(async (element: HTMLAudioElement) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    return element.currentTime;
  });
  check(Math.abs(at - 45) < 1 && Math.abs(resumed - at) < 1.5,
    `another take picks up at the same moment: left ${claimed.song.id} at ${at.toFixed(1)} s (asked 45), take 1 at ${resumed.toFixed(1)} s`);

  const redo = await takes.beforePress(firstTake, { kind: "redo", part: "Chorus", mode: "keep_beat" });
  await page.getByRole("button", { name: /^Redo “Chorus”, keeping its beat/ }).click();
  const redone = await takes.selected(redo);
  await page.getByRole("button", { name: "Make another take" }).waitFor({ timeout: 60_000 });
  const redoneAt = await page.locator(".player-bar audio").evaluate(async (element: HTMLAudioElement) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    return element.currentTime;
  });
  const redoneTake = await takes.heard(redone);
  const chorusStart = redoneTake.lines!.find((candidate) => candidate.text === "Sing it loud")!.start!;
  check(redoneAt >= chorusStart - 4 && redoneAt <= chorusStart + 1,
    `Redo makes another take and plays it from just before the part: at ${redoneAt.toFixed(1)} s, the chorus at ${chorusStart} s`);

  // A redone take says which part of which take it made again (How it was made), and the take's hearing
  // (the stand-in skips the first line again) is counted above the lyrics.
  const howMade = page.locator("details", { hasText: "How it was made" });
  await howMade.locator("summary").click();
  const origin = "“Chorus” of take 1 made again, keeping its beat";
  check((await howMade.innerText()).includes(origin), `a redone take says what it came from: "${origin}"`);
  await page.locator(".lyrics-row.not-sung").first().waitFor({ timeout: 60_000 });
  const skippedNote = await page.locator(".lyrics-area .song-note").innerText();
  check(skippedNote.startsWith("1 line wasn't sung"), `the lyrics say how many lines were skipped: "${skippedNote}"`);

  // Restyle the redone take. Extra takes can change its number.
  await page.locator(".song-actions").getByRole("button", { name: "Restyle" }).click();
  await page.locator("form.restyle").getByRole("button", { name: "Acoustic" }).click();
  await page.getByRole("radio", { name: /^Close/ }).check();
  await page.screenshot({ path: path.join(local, "screens", "check-restyle.png") }); // what the form looks like
  const style = words.restyle.examples.find((example) => example.label === "Acoustic")!.style;
  const restyle = await takes.beforePress(redoneTake, { kind: "restyle", style, strength: "close" });
  await page.locator("form.restyle button[type=submit]").click();
  const restyled = await takes.selected(restyle);
  await page.getByRole("button", { name: "Make another take" }).waitFor({ timeout: 60_000 });
  await page.locator("details", { hasText: "How it was made" }).locator("summary").click();
  const restyledOrigin = `made again as “${style}”, close`;
  check((await page.locator("details", { hasText: "How it was made" }).innerText()).includes(restyledOrigin),
    `a restyle makes another take that says what it came from: "…${restyledOrigin}"`);

  // The layout (docs/features/player-and-library.md › Now): the player bar at the foot seeks on the
  // song's shape and stays in view, a part pressed plays from it, the list searches, and at this width
  // the page itself never scrolls: the columns do.
  const wave = page.locator(".wave");
  const waveBox = (await wave.boundingBox())!;
  await wave.click({ position: { x: waveBox.width * 0.4, y: waveBox.height / 2 } });
  const barAudio = page.locator(".player-bar audio");
  const sought = await barAudio.evaluate(async (element: HTMLAudioElement) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    return { at: element.currentTime, duration: element.duration };
  });
  check(Math.abs(sought.at - sought.duration * 0.4) < sought.duration * 0.03,
    `the player bar seeks on the song's shape: asked 40%, at ${((100 * sought.at) / sought.duration).toFixed(0)}%`);
  const window = await page.evaluate(() => ({
    height: innerHeight, width: innerWidth,
    pageScrolls: document.scrollingElement!.scrollHeight > document.scrollingElement!.clientHeight + 1,
  }));
  const barBox = (await page.locator(".player-bar").boundingBox())!;
  check(!window.pageScrolls && Math.round(barBox.y + barBox.height) <= window.height,
    `the player bar stays at the window's foot (ends at ${Math.round(barBox.y + barBox.height)} of ${window.height} px) and the page doesn't scroll at ${window.width} px`);
  const part = page.locator(".parts .part").first();
  const partName = await part.textContent();
  await part.click();
  const fromPart = await barAudio.evaluate(async (element: HTMLAudioElement) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    return element.currentTime;
  });
  const restyledTake = await takes.heard(restyled);
  const firstSung = restyledTake.lines!.find((candidate) => candidate.start !== null)!.start!;
  check(fromPart >= firstSung / 2 - 1 && fromPart <= firstSung + 1.5,
    `a pressed part plays from it: "${partName}" from ${fromPart.toFixed(1)} s (its first line at ${firstSung} s)`);
  await page.getByLabel("Search your songs").fill("zzzz-no-such-song");
  const noMatch = await page.getByText("No song matches that.").isVisible();
  await page.getByLabel("Search your songs").fill("");
  const listed = await page.locator(".song-item").count();
  check(noMatch && listed >= 1, `the list searches: nothing for a made-up word, ${listed} song back when cleared`);

  // The words come first (docs/features/lyrics.md › Decided): 40 own lines asked at about a minute come back
  // as 2:50, and the song says so.
  await page.getByRole("radio", { name: "My lyrics" }).check();
  await page.getByLabel("Your lyrics").fill("[Verse]\n" + Array.from({ length: 40 }, (_, index) => `Line number ${index + 1} of the song`).join("\n"));
  await page.getByLabel("Length").selectOption("60");
  const longSong = await takes.makeSong(restyledTake, { instrumental: false });
  await page.getByText(/so every line fits; you chose about 1:00/).waitFor({ timeout: 120_000 });
  await page.getByRole("button", { name: "Make another take" }).waitFor({ timeout: 60_000 });
  const raised = await loaded(page.locator(".player-bar audio"));
  check(raised >= 165 && raised <= 175, `a length too short for the words is raised and said so: 40 lines at "about 1 minute" came back as ${raised.toFixed(0)} s`);
  await page.evaluate(() => { for (const box of document.querySelectorAll(".column-side, .column-song, main")) box.scrollTo(0, 0); }); // whichever box scrolls at this width
  await page.screenshot({ path: path.join(local, "screens", "check-length-raised.png") }); // what the note looks like
  await takes.heard(longSong);
  // No singing is made exactly as long as asked (docs/features/making-songs.md).
  await page.getByRole("radio", { name: "No singing" }).check();
  await page.getByLabel("Length").selectOption({ label: "Exactly 45 seconds" });
  const instrumental = await takes.makeSong(longSong.song, { instrumental: true });
  await page.getByRole("button", { name: "Make another take" }).waitFor({ timeout: 120_000 });
  const exact = await loaded(page.locator(".player-bar audio"));
  check(Math.abs(exact - 45) < 0.5, `No singing is made exactly as long as asked: "Exactly 45 seconds" came back as ${exact.toFixed(1)} s`);
  await page.getByRole("radio", { name: "Write for me" }).check();
  await page.getByLabel("Length").selectOption("");

  // An occasion starter (docs/features/making-songs.md): it fills the idea and asks for the name; the box says
  // the line the chorus will start with, and the engine sings it there.
  await page.getByRole("button", { name: "Birthday", exact: true }).click();
  const nameBox = page.getByLabel("Their name");
  const asked = await nameBox.evaluate((element) => element === document.activeElement);
  await nameBox.fill("Maya");
  const said = await page.locator("#name-hint").innerText();
  check(asked && /birthday/.test(await ideaBox.inputValue()) && said.includes("Happy birthday, dear Maya"),
    `an occasion fills the idea and asks for the name: "${await ideaBox.inputValue()}"; ${said}`);
  const birthday = await takes.makeSong(instrumental.song, { instrumental: false });
  await page.getByRole("button", { name: "Make another take" }).waitFor({ timeout: 120_000 });
  const named = (await takes.heard(birthday)).text.lyrics.split("\n");
  check(named[named.indexOf("[Chorus]") + 1] === "Happy birthday, dear Maya", `the chorus starts with the person's line: ${named.join(" / ")}`);

  // Save as MP3, the save dialog answered here: LAME loads at run time from its own file
  // (vite.config.ts), and the copy carries its title, lyrics and cover (id3.ts).
  const copy = path.join(local, "app-data", "saved-copy.mp3");
  await running.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, copy);
  await page.getByRole("button", { name: "Save as MP3" }).click();
  await page.getByText(`Saved: ${copy}`).waitFor({ timeout: 60_000 });
  const saved = await readFile(copy);
  const firstFrame = 10 + ((saved[6]! << 21) | (saved[7]! << 14) | (saved[8]! << 7) | saved[9]!); // after the tag
  check(saved.subarray(0, 3).toString("latin1") === "ID3" && saved[firstFrame] === 0xff && (saved[firstFrame + 1]! & 0xe0) === 0xe0,
    `Save as MP3 writes a tagged MP3 (${Math.round(saved.length / 1024)} KB)`);

  // The timed lyrics as an LRC file (docs/features/export-and-sharing.md): a line each time it's sung, once heard
  // (the stand-in sings the last two again at the end, so the last is there twice).
  await page.locator(".lyrics-row.not-sung").first().waitFor({ timeout: 60_000 });
  const lyricsCopy = path.join(local, "app-data", "saved-lyrics.lrc");
  await running.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, lyricsCopy);
  await page.getByRole("button", { name: "Save lyrics as LRC" }).click();
  await page.getByText(`Saved: ${lyricsCopy}`).waitFor({ timeout: 30_000 });
  const lrc = await readFile(lyricsCopy, "utf8");
  const lastSung = named.filter((line) => line.trim() && !line.startsWith("[")).at(-1)!;
  check(lrc.startsWith("[ti:") && lrc.split("\n").filter((line) => line.endsWith(`]${lastSung}`)).length === 2,
    `Save lyrics as LRC writes each line every time it's sung: "${lastSung}" twice in ${lrc.split("\n").length - 1} lines`);

  // Report this song (docs/features/feedback-and-support.md): the form with only a message and an address,
  // nothing of the song; from the repo a dry run, as the feedback below.
  await page.getByRole("button", { name: "Report this song" }).click();
  check((await page.getByLabel("Include details about this computer").count()) === 0, "a song report offers no details to add");
  await page.getByLabel("What's wrong with it?").fill("The app check, reporting a song as a dry run.");
  await page.getByRole("button", { name: "Send report" }).click();
  const reported = await page.getByText(/^Thank you\. We read every report/).waitFor({ timeout: 30_000 }).then(() => true, () => false);
  check(reported, "a song report reaches hubnx.com (a dry run)");
  await page.getByRole("button", { name: "Done" }).click();

  // Feedback, as a person sends it: from Settings, the details ticked and shown first. From the repo it
  // only ever asks hubnx.com for a dry run (electron/main.ts), so this writes no report.
  await page.getByRole("button", { name: "Settings" }).click();
  const feedback = page.locator("#feedback");
  await feedback.evaluate((dialog) => dialog.addEventListener("beforetoggle", () => {
    dialog.dataset.preview = String(dialog.querySelector("img")?.src.startsWith("data:image/png;base64,"));
  }, { once: true }));
  await page.getByRole("button", { name: "Send feedback" }).click();
  await page.getByLabel("Your message").fill("The app check, sending its feedback as a dry run.");
  const picture = feedback.locator("#feedback-picture");
  await feedback.locator("img").evaluate((image: HTMLImageElement) => image.decode(), undefined, { timeout: 5000 });
  check(await feedback.getAttribute("data-preview") === "true" && !await picture.isChecked(), "the preview is there before the form opens and starts unticked");
  for (const checked of [true, false, true]) await picture.setChecked(checked);
  await page.getByLabel("Include details about this computer").check();
  // The app's logs come after the facts, the home folder in them shown as ~ (electron/feedback-logs.ts).
  const shown = await page.locator(".feedback-details").waitFor({ timeout: 10_000 }).then(() => true, () => false);
  const details = shown ? await page.locator(".feedback-details").innerText() : "";
  check(details.startsWith(APP_NAME) && !details.includes(homedir()), `the details show before sending, with no home folder in them: "${details.split("\n")[0]}"`);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const thanked = await page.getByText("Thank you. It's on its way.").waitFor({ timeout: 30_000 }).then(() => true, () => false);
  check(thanked, "feedback reaches hubnx.com (a dry run)");
} catch (error) {
  failures.push(String(error));
  throw error;
} finally {
  if (failures.length) console.error(`--- the app said:\n${said.join("").trim() || "(nothing)"}`);
  try { await unsubscribe?.(); } finally { await running.close(); }
}
const moved = stillBehind();
if (moved) failures.push(moved);
if (failures.length) {
  console.error(`${failures.length} app checks failed`);
  process.exit(1);
}
console.log("app checks passed");
