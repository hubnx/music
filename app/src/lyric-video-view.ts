/**
 * *Save as video* (its rules: lyric-video.ts): a dialog with the two choices (the tag, on by
 * default; the size, a phone's by default), then the video made here (lyric-video-encode.ts) with its progress and a
 * Cancel that stops it at once and keeps nothing, then saved where the person picks, as every copy is (main.ts ›
 * saveCopy). Where the sound will be MP3 (no AAC encoder: Linux), it says some phones may not play it, before.
 */
import { canEncodeAudio } from "mediabunny";
import { button, element } from "./dom.ts";
import { cuesOf, timeLyrics } from "./lyric-lines.ts";
import { VIDEO_SIZES, type VideoSize } from "./lyric-video.ts";
import { lyricVideo } from "./lyric-video-encode.ts";
import { APP_NAME, songUrl, type MusicApi, type Song } from "./shared/app-api.ts";
import { decodeSong } from "./song-audio.ts";
import { words } from "./words.ts";

/** A song's lyric video, its lines lit as sung: made here for Save as video and for a phone (phone-view.ts). */
export async function songVideo(song: Song, choice: { size: VideoSize; tag: boolean }, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<Uint8Array> {
  const samples = await decodeSong(songUrl(song.id));
  const cues = song.instrumental ? [] : cuesOf(timeLyrics(song.text.lyrics, song.lines, song.heard));
  const { bytes } = await lyricVideo({ samples, lengthSeconds: song.lengthSeconds, cues, size: choice.size,
    text: { title: song.title, appName: APP_NAME, tag: choice.tag } }, onProgress, signal);
  return bytes;
}

export async function openLyricVideo(api: MusicApi, dialog: HTMLDialogElement, song: Song): Promise<void> {
  const text = words.video;
  const tag = element("input", { type: "checkbox", id: "video-tag", checked: true });
  const size = (value: VideoSize, label: string, checked: boolean) => element("label", { className: "choice" },
    element("input", { type: "radio", name: "video-size", value, checked }), label);
  const seconds = song.lengthSeconds;
  const megabytes = (chosen: VideoSize) => Math.round(((VIDEO_SIZES[chosen].bitrate + 160_000) * seconds) / 8 / 1_000_000);
  const mp3Sound = !(await canEncodeAudio("aac", { numberOfChannels: 2, sampleRate: 48_000, bitrate: 160_000 }));
  const said = element("p", { className: "form-message", attributes: { "aria-live": "polite" } });
  const make = element("button", { type: "submit", className: "primary", textContent: text.make });
  const form: HTMLFormElement = element("form", { onsubmit: (event: SubmitEvent) => { event.preventDefault(); void run(); } },
    element("h2", { id: "video-heading", textContent: text.heading }),
    element("p", { className: "hint", textContent: text.intro }),
    element("div", { className: "field" }, element("label", { className: "choice" }, tag, text.tag(APP_NAME))),
    element("fieldset", { className: "field" }, element("legend", { textContent: text.sizeLegend }),
      element("div", { className: "choice-row" }, size("phone", text.phone(megabytes("phone")), true), size("larger", text.larger(megabytes("larger")), false))),
    ...(mp3Sound ? [element("p", { className: "notice", textContent: text.mp3Sound })] : []),
    said,
    element("div", { className: "actions dialog-actions" }, button(words.cancel, () => dialog.close()), make));
  dialog.replaceChildren(form);
  dialog.showModal();

  async function run(): Promise<void> {
    const chosen = (form.querySelector<HTMLInputElement>('input[name="video-size"]:checked')?.value ?? "phone") as VideoSize;
    const controller = new AbortController();
    const fill = element("div", { className: "progress-fill" });
    const line = element("p", { className: "progress-line", textContent: text.making(0) });
    const bar = element("div", { className: "progress-bar", attributes: { role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-label": text.heading } }, fill);
    dialog.replaceChildren(element("div", {},
      element("h2", { id: "video-heading", textContent: text.heading }),
      element("div", { className: "progress" }, line, bar),
      element("p", { className: "hint", textContent: text.takes }),
      element("div", { className: "actions dialog-actions" }, button(words.cancel, () => controller.abort()))));
    dialog.addEventListener("cancel", () => controller.abort(), { once: true }); // Escape stops it too
    try {
      const bytes = await songVideo(song, { size: chosen, tag: tag.checked }, (fraction) => {
        const percent = Math.round(fraction * 100);
        fill.style.width = `${percent}%`;
        bar.setAttribute("aria-valuenow", String(percent));
        line.textContent = text.making(percent);
      }, controller.signal);
      void api.noteLyricVideo({ size: chosen, tag: tag.checked });
      const where = await api.saveCopy(song.id, "mp4", bytes);
      dialog.replaceChildren(element("div", {},
        element("h2", { id: "video-heading", textContent: text.heading }),
        element("p", { textContent: where ? words.song.saved(where) : text.notSaved }),
        element("div", { className: "actions dialog-actions" }, button(words.done, () => dialog.close(), "primary"))));
    } catch (error) {
      if (controller.signal.aborted) {
        dialog.close(); // stopped by the person: nothing kept
        return;
      }
      console.error("lyric_video_failed", error);
      dialog.replaceChildren(element("div", {},
        element("h2", { id: "video-heading", textContent: text.heading }),
        element("p", { textContent: text.failed }),
        element("div", { className: "actions dialog-actions" }, button(words.done, () => dialog.close(), "primary"))));
    }
  }
}
