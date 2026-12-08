/**
 * One frame of the lyric video (its rules: lyric-video.ts): the song's colors from its title, as its cover has
 * (drawn-text.ts), the title at the top, the line being sung large in the middle with the next under it, a thin bar of
 * how far the song is, and, unless turned off, a small "Made with" tag with the site's short address. Laid out for the
 * phone size (720×1280) and scaled for the larger; the sung line is at least 40 px high on a phone (the brief).
 */
import { titleHue, wrapText } from "./drawn-text.ts";
import { rightToLeft, TAG_ADDRESS, type Moment } from "./lyric-video.ts";

const FONT = `system-ui, -apple-system, "Segoe UI", "Noto Sans", "Noto Sans CJK SC", "Noto Sans Arabic", sans-serif`;
const BASE_WIDTH = 720;

export interface FrameText {
  title: string;
  appName: string;
  tag: boolean;
}

// The backdrop drifts slowly, one turn in this many seconds, so a frame between lines doesn't read as a still
// (review gate 2): slow enough never to pull the eye from the words.
const DRIFT_SECONDS = 24;

export function drawFrame(context: OffscreenCanvasRenderingContext2D, width: number, height: number, text: FrameText, moment: Moment, seconds: number): void {
  const scale = width / BASE_WIDTH;
  const px = (size: number) => Math.round(size * scale);
  const margin = px(56);
  const hue = titleHue(text.title);
  const turn = (seconds / DRIFT_SECONDS) * 2 * Math.PI;
  const drift = { x: Math.cos(turn) * width * 0.25, y: Math.sin(turn) * height * 0.08 };
  const background = context.createLinearGradient(drift.x, drift.y, width * 0.4 - drift.x, height - drift.y);
  background.addColorStop(0, `hsl(${hue} 60% 34%)`);
  background.addColorStop(1, `hsl(${(hue + 40) % 360} 65% 14%)`);
  context.fillStyle = background;
  context.fillRect(0, 0, width, height);
  context.fillStyle = "white";
  context.textAlign = "center";
  context.textBaseline = "alphabetic";

  const fits = (font: string) => (candidate: string) => {
    context.font = font;
    return context.measureText(candidate).width <= width - 2 * margin;
  };
  const block = (lines: string[], font: string, lineHeight: number, top: number, alpha: number) => {
    context.font = font;
    context.globalAlpha = alpha;
    lines.forEach((line, index) => {
      context.direction = rightToLeft(line) ? "rtl" : "ltr";
      context.fillText(line, width / 2, top + index * lineHeight);
    });
    context.globalAlpha = 1;
    context.direction = "ltr";
  };

  // The title, small and steady at the top.
  const titleFont = `700 ${px(40)}px ${FONT}`;
  block(wrapText(text.title, fits(titleFont), 2), titleFont, px(50), px(150), 0.92);

  // The line: large, lit while sung, softer while it waits in a pause; the next under it, smaller.
  if (moment.line) {
    const lineFont = `800 ${px(64)}px ${FONT}`;
    const lines = wrapText(moment.line, fits(lineFont), 4);
    const lineHeight = px(80);
    const top = height * 0.46 - ((lines.length - 1) * lineHeight) / 2;
    block(lines, lineFont, lineHeight, top, moment.lit ? 1 : 0.6);
    if (moment.next) {
      const nextFont = `600 ${px(40)}px ${FONT}`;
      block(wrapText(moment.next, fits(nextFont), 2), nextFont, px(52), top + lines.length * lineHeight + px(40), 0.5);
    }
  }

  // How far the song is.
  const barTop = height - px(170);
  context.globalAlpha = 0.28;
  context.fillRect(margin, barTop, width - 2 * margin, px(6));
  context.globalAlpha = 0.9;
  context.fillRect(margin, barTop, (width - 2 * margin) * moment.progress, px(6));
  context.globalAlpha = 1;

  if (text.tag) {
    context.font = `500 ${px(26)}px ${FONT}`;
    context.globalAlpha = 0.8;
    context.fillText(`Made with ${text.appName} · ${TAG_ADDRESS}`, width / 2, height - px(90));
    context.globalAlpha = 1;
  }
}
