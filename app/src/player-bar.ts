/**
 * The player bar at the window's foot (docs/features/player-and-library.md › Now): the song playing,
 * play and pause, the time, the song's shape to seek on, and the volume. It stays while the studio's
 * columns scroll, so the player is never scrolled away (a laptop test, 2026-11-04). The
 * studio hands it each take's player; the bar binds to one at a time.
 */
import { element, playIcon } from "./dom.ts";
import { songLength } from "./format.ts";
import type { Song } from "./shared/app-api.ts";
import { drawWaveform, waveformOf } from "./waveform.ts";
import { words } from "./words.ts";

export class PlayerBar {
  private audio: HTMLAudioElement | null = null;
  private listening: AbortController | null = null;
  private frame = 0;
  private bars: Float32Array | null = null;
  private seeking = false; // the slider held: the song's own time doesn't move it back meanwhile
  private volume = 1;
  private readonly title = element("span", { className: "player-song" });
  private readonly take = element("span", { className: "hint player-take" });
  private readonly play = element("button", { type: "button", className: "player-play", attributes: { "aria-label": words.player.play } }, playIcon("play"));
  private readonly at = element("span", { className: "player-time", textContent: "0:00" });
  private readonly total = element("span", { className: "player-time", textContent: "0:00" });
  private readonly canvas = element("canvas", { attributes: { "aria-hidden": "true" } });
  // A slider over the drawing: the mouse and the keyboard seek through it, and screen readers read it.
  private readonly seek = element("input", { type: "range", className: "wave-seek", min: "0", max: "0", step: "1", value: "0",
    attributes: { "aria-label": words.player.position } });
  private readonly wave = element("div", { className: "wave" }, this.canvas, this.seek);
  private readonly volumeSlider = element("input", { type: "range", className: "player-volume", min: "0", max: "1", step: "0.05", value: "1",
    attributes: { "aria-label": words.player.volume } });

  constructor(private readonly root: HTMLElement) {
    root.replaceChildren(element("div", { className: "player-bar-inner" },
      element("div", { className: "player-titles" }, this.title, this.take),
      this.play, this.at, this.wave, this.total, this.volumeSlider));
    this.play.onclick = () => {
      if (!this.audio) return;
      if (this.audio.paused) void this.audio.play();
      else this.audio.pause();
    };
    this.seek.addEventListener("input", () => {
      if (!this.audio) return;
      this.seeking = true;
      this.audio.currentTime = Number(this.seek.value);
      this.tick();
    });
    this.seek.addEventListener("change", () => {
      this.seeking = false;
    });
    this.volumeSlider.addEventListener("input", () => {
      this.volume = Number(this.volumeSlider.value);
      if (this.audio) this.audio.volume = this.volume;
    });
    new ResizeObserver(() => this.draw()).observe(this.wave);
  }

  /** This take's player, in the bar: its title, the take it is, and its shape once decoded. */
  show(song: Song, audio: HTMLAudioElement, take: string | null): void {
    this.unbind();
    this.audio = audio;
    audio.volume = this.volume;
    this.root.append(audio); // no controls of its own; in the page so the checks can reach it
    this.title.textContent = song.title;
    this.take.textContent = take ?? "";
    this.bars = null;
    this.seek.max = String(Math.ceil(song.lengthSeconds));
    this.total.textContent = songLength(song.lengthSeconds);
    this.root.hidden = false;
    this.listening = new AbortController();
    const { signal } = this.listening;
    for (const change of ["play", "pause", "ended"]) audio.addEventListener(change, () => this.playingChanged(), { signal });
    audio.addEventListener("timeupdate", () => this.tick(), { signal });
    audio.addEventListener("loadedmetadata", () => {
      if (audio.duration) {
        this.seek.max = String(Math.ceil(audio.duration));
        this.total.textContent = songLength(audio.duration);
      }
      this.tick();
    }, { signal });
    this.playingChanged();
    this.tick();
    void waveformOf(audio.src).then((bars) => {
      if (this.audio !== audio) return;
      this.bars = bars;
      this.draw();
    }, (error: unknown) => console.error("waveform_failed", error)); // the bar still seeks, over flat dashes
  }

  /** The take's place among its song's takes ("Take 2 of 3"), when a take made in the background joins them. */
  setTake(take: string | null): void {
    this.take.textContent = take ?? "";
  }

  hide(): void {
    this.unbind();
    this.root.hidden = true;
  }

  private unbind(): void {
    this.listening?.abort();
    this.listening = null;
    cancelAnimationFrame(this.frame);
    this.audio?.pause();
    this.audio?.remove();
    this.audio = null;
  }

  private playingChanged(): void {
    const paused = this.audio?.paused ?? true;
    this.play.replaceChildren(playIcon(paused ? "play" : "pause"));
    this.play.setAttribute("aria-label", paused ? words.player.play : words.player.pause);
    cancelAnimationFrame(this.frame);
    if (!paused) this.animate();
  }

  /** While playing, the played part advances every frame, not every quarter second. */
  private animate(): void {
    this.frame = requestAnimationFrame(() => {
      this.draw();
      if (this.audio && !this.audio.paused) this.animate();
    });
  }

  private tick(): void {
    if (!this.audio) return;
    const at = songLength(this.audio.currentTime);
    this.at.textContent = at;
    if (!this.seeking) this.seek.value = String(this.audio.currentTime);
    this.seek.setAttribute("aria-valuetext", words.player.positionText(at, this.total.textContent ?? ""));
    this.draw();
  }

  private draw(): void {
    const duration = this.audio?.duration || Number(this.seek.max) || 0;
    const played = this.audio && duration ? this.audio.currentTime / duration : 0;
    const style = getComputedStyle(this.root);
    drawWaveform(this.canvas, this.bars, played, { played: style.getPropertyValue("--accent").trim(), rest: style.getPropertyValue("--line-strong").trim() });
  }
}
