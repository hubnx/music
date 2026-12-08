/**
 * The song's shape, drawn in the player bar as bars to seek on (docs/features/player-and-library.md ›
 * Now): each bar is the loudness of its slice of the song, so a quiet intro and a loud chorus show.
 * Computed once per song from the decoded sound and kept for the songs last played.
 */
import type { Samples } from "./audio-files.ts";
import { decodeSong } from "./song-audio.ts";

export const WAVEFORM_BARS = 200;
const SONGS_KEPT = 12;

/** Each bar's height, 0 to 1: the loudness (root mean square) of its slice of the song, over every
 * channel, scaled so the loudest bar is 1. Pure, so the tests run in plain Node. */
export function waveformBars(samples: Samples, bars = WAVEFORM_BARS): Float32Array {
  const heights = new Float32Array(bars);
  const length = samples.channels[0]?.length ?? 0;
  if (!length || !samples.channels.length) return heights;
  for (let bar = 0; bar < bars; bar += 1) {
    const start = Math.floor((bar * length) / bars);
    const end = Math.max(start + 1, Math.floor(((bar + 1) * length) / bars));
    let sum = 0;
    for (const channel of samples.channels) {
      for (let index = start; index < end; index += 1) {
        const sample = channel[index] ?? 0;
        sum += sample * sample;
      }
    }
    heights[bar] = Math.sqrt(sum / ((end - start) * samples.channels.length));
  }
  let loudest = 0;
  for (const height of heights) loudest = Math.max(loudest, height);
  if (loudest > 0) for (let bar = 0; bar < bars; bar += 1) heights[bar] = heights[bar]! / loudest;
  return heights;
}

const kept = new Map<string, Promise<Float32Array>>();

/** A song's bars, decoded once and kept while it's among the songs last played. */
export function waveformOf(url: string): Promise<Float32Array> {
  const found = kept.get(url);
  if (found) return found;
  const bars = decodeSong(url).then(waveformBars);
  kept.set(url, bars);
  bars.catch(() => kept.delete(url));
  if (kept.size > SONGS_KEPT) kept.delete(kept.keys().next().value!);
  return bars;
}

/** Draws the bars across the canvas, the played part in one color and the rest in another; with no
 * bars yet (still decoding), a flat row of short dashes. */
export function drawWaveform(canvas: HTMLCanvasElement, bars: Float32Array | null, playedFraction: number,
  colours: { played: string; rest: string }): void {
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const ratio = window.devicePixelRatio || 1;
  const [wantedWidth, wantedHeight] = [Math.round(width * ratio), Math.round(height * ratio)];
  if (canvas.width !== wantedWidth || canvas.height !== wantedHeight) {
    canvas.width = wantedWidth;
    canvas.height = wantedHeight;
  }
  const context = canvas.getContext("2d");
  if (!context) return;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  const count = bars?.length ?? WAVEFORM_BARS;
  const slot = width / count;
  const barWidth = Math.max(1, slot - 1);
  for (let bar = 0; bar < count; bar += 1) {
    const level = bars ? bars[bar]! : 0.08;
    const barHeight = Math.max(2, level * height);
    context.fillStyle = (bar + 0.5) / count <= playedFraction ? colours.played : colours.rest;
    context.beginPath();
    context.roundRect(bar * slot, (height - barHeight) / 2, barWidth, barHeight, 1);
    context.fill();
  }
}
