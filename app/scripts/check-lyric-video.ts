/**
 * Checks Save as video as a person meets it (src/lyric-video-view.ts; its rules: src/lyric-video.ts),
 * on the stand-in engine with a full-length song: the dialog with its two choices, a video made to the end and saved
 * (the save dialog answered here), the file an MP4 with its index at the front (phones play it as it arrives), H.264
 * video and the sound this computer encodes, played back by Chromium at the size and length asked; a Cancel stops a
 * second one at once and keeps nothing; then a song in Korean and Arabic, whose frames are kept to look at. Pictures of
 * the dialog and of frames go in music/local/screens/ (10-lyric-video-*.png), the videos beside them; it fails loudly.
 *
 *   pnpm build && pnpm exec node scripts/check-lyric-video.ts
 */
import { readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { ElectronApplication } from "playwright-core";
import { appWithSong } from "./stand-in-song.ts";
import { appFolder, watchFrontmost } from "./start.ts";
// Behind whatever the developer is doing: fails loudly if the app in front changed (start.ts › watchFrontmost).
const stillBehind = watchFrontmost();

const local = path.resolve(appFolder, "..", "local");
const saved = path.join(local, "screens", "10-lyric-video.mp4");
const failures: string[] = [];
const said: string[] = []; // what the app wrote to its console, printed on a failure

function check(passed: boolean, line: string): void {
  console.log(`${passed ? "ok" : "FAILED"}: ${line}`);
  if (!passed) failures.push(line);
}

/** A saved video played back in a window of its own (the app's refuses to play files from disk, its media-src, as it
 * should): its size, its length, and a frame at each share of its length, as PNG data addresses. */
async function playBack(app: ElectronApplication, file: string, shares: number[]) {
  return app.evaluate(async ({ BrowserWindow }, { file: video, blank, at }) => {
    const window = new BrowserWindow({ show: false });
    await window.loadFile(blank);
    const result = await window.webContents.executeJavaScript(`(async () => {
      const video = document.createElement("video");
      video.src = ${JSON.stringify(video)};
      video.muted = true;
      await new Promise((resolve, reject) => { video.onloadeddata = resolve; video.onerror = () => reject(new Error(String(video.error && video.error.message))); });
      const frames = [];
      for (const share of ${JSON.stringify(at)}) {
        video.currentTime = video.duration * share;
        await new Promise((resolve) => { video.onseeked = resolve; });
        const canvas = document.createElement("canvas");
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        canvas.getContext("2d").drawImage(video, 0, 0);
        frames.push(canvas.toDataURL("image/png"));
      }
      return { width: video.videoWidth, height: video.videoHeight, duration: video.duration, frames };
    })()`) as { width: number; height: number; duration: number; frames: string[] };
    window.destroy();
    return result;
  }, { file: pathToFileURL(file).href, blank: path.join(appFolder, "scripts", "webcodecs-probe", "probe.html"), at: shares });
}

/** The app with a song (stand-in-song.ts), and the save dialog answered with `file`. */
async function songWith(lyrics: string, file: string) {
  await rm(file, { force: true });
  const opened = await appWithSong(lyrics, said, path.join(local, "screens", "10-lyric-video-failed.png"));
  await opened.app.evaluate(({ dialog }, chosen) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: chosen })) as typeof dialog.showSaveDialog;
  }, file);
  return opened;
}

const lyrics = "[Verse]\nOn the open road\nWith the windows down\nThe radio on\n[Chorus]\nSing it loud\nAll the way to town\nSing it loud";
let { app: running, window: page } = await songWith(lyrics, saved);
try {
  await page.getByRole("button", { name: "Save as video…" }).click();
  const dialog = page.locator("#video");
  await dialog.getByRole("button", { name: "Make video" }).waitFor();
  check(await dialog.locator("#video-tag").isChecked() && await dialog.locator('input[value="phone"]').isChecked(),
    "the dialog opens with the tag on and a phone's size, as the brief asks");
  await page.screenshot({ path: path.join(local, "screens", "10-lyric-video-dialog.png") });
  const started = Date.now();
  await dialog.getByRole("button", { name: "Make video" }).click();
  await dialog.getByRole("button", { name: "Done" }).waitFor({ timeout: 300_000 });
  const tookSeconds = (Date.now() - started) / 1000;
  const bytes = await readFile(saved);
  const text = bytes.toString("latin1");
  check(text.slice(4, 8) === "ftyp" && text.indexOf("moov") < text.indexOf("mdat"), `an MP4 with its index at the front, ${(bytes.length / 1e6).toFixed(1)} MB, made in ${tookSeconds.toFixed(0)} s`);
  check(text.includes("avc1") && (text.includes("mp4a") || text.includes(".mp3")), `H.264 video and ${text.includes("mp4a") ? "AAC or MP3" : "unknown"} sound`);

  // Played back by Chromium: its size and length, and frames with a line lit.
  const played = await playBack(running, saved, [0.25, 0.5]);
  const song = await page.evaluate(async () => (await window.music.songs())[0]!.lengthSeconds);
  check(played.width === 720 && played.height === 1280 && Math.abs(played.duration - song) < 1,
    `Chromium plays it: ${played.width}×${played.height}, ${played.duration.toFixed(1)} s for a ${song} s song`);
  for (const [index, frame] of played.frames.entries()) {
    await writeFile(path.join(local, "screens", `10-lyric-video-frame-${index + 1}.png`), Buffer.from(frame.split(",")[1]!, "base64"));
  }

  // A second one, canceled at once: stopped, nothing saved.
  await dialog.getByRole("button", { name: "Done" }).click();
  await rm(saved, { force: true });
  await page.getByRole("button", { name: "Save as video…" }).click();
  await dialog.getByRole("button", { name: "Make video" }).click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  const closed = await page.waitForFunction(
    () => document.querySelector<HTMLDialogElement>("#video")?.open === false,
    null,
    { timeout: 15_000 },
  ).then(() => true, () => false);
  const stillOpen = await dialog.evaluate((element) => (element as HTMLDialogElement).open);
  const written = await stat(saved).catch(() => null);
  check(closed && !stillOpen && !written,
    `Cancel stops it at once, closes the dialog, and saves nothing${!closed ? " (#video stayed open past 15 s)" : ""}${written ? ` (wrote ${written.size} bytes)` : ""}`);

  // Korean and Arabic, right to left: their frames, to look at (no boxes, the Arabic read right to left).
  await running.close();
  const scripts = path.join(local, "screens", "10-lyric-video-scripts.mp4");
  ({ app: running, window: page } = await songWith("[Verse]\n바다로 가는 길 위에서\nأغنية للطريق الطويل\n[Chorus]\n함께 노래해\nنغني معا حتى الصباح", scripts));
  await page.getByRole("button", { name: "Save as video…" }).click();
  await page.locator("#video").getByRole("button", { name: "Make video" }).click();
  await page.locator("#video").getByRole("button", { name: "Done" }).waitFor({ timeout: 300_000 });
  const lines = await playBack(running, scripts, [0.1, 0.14, 0.18, 0.22]); // the stand-in hears each line in turn from 5 s, so each is lit there
  for (const [index, frame] of lines.frames.entries()) {
    await writeFile(path.join(local, "screens", `10-lyric-video-scripts-${index + 1}.png`), Buffer.from(frame.split(",")[1]!, "base64"));
  }
  check(lines.frames.length === 4, "a Korean and Arabic song's video made, its frames kept to look at (10-lyric-video-scripts-*.png)");
} catch (error) {
  failures.push(String(error));
  // What the window showed when it failed: its picture beside the others, and its words here.
  await page.screenshot({ path: path.join(local, "screens", "10-lyric-video-failed.png") }).catch(() => undefined);
  const shown = await page.locator("body").innerText().catch(() => "(unreadable)");
  console.error(`${String(error)}\n--- the window showed:\n${shown.slice(0, 3000)}\n--- the app said:\n${said.join("\n") || "(nothing)"}`);
} finally {
  await running.close();
}
const moved = stillBehind();
if (moved) failures.push(moved);
if (failures.length) {
  console.error(`${failures.length} lyric-video checks failed`);
  process.exit(1);
}
console.log("lyric-video checks passed");
