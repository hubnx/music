/**
 * A cover for a saved song, so it looks finished in a music app or on a phone (rivals add cover art:
 * docs/features/export-and-sharing.md). No image model: the colors come from the title, the words are the title
 * and the app's name, plainly set at the foot of the square.
 */
import { titleHue, wrapText } from "./drawn-text.ts";

const SIZE = 600;
const MARGIN = 48;
const FONT = `system-ui, -apple-system, "Segoe UI", sans-serif`;

export async function coverArt(title: string, appName: string): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no 2d canvas");
  const hue = titleHue(title);
  const gradient = context.createLinearGradient(0, 0, SIZE, SIZE);
  gradient.addColorStop(0, `hsl(${hue} 65% 46%)`);
  gradient.addColorStop(1, `hsl(${(hue + 40) % 360} 70% 22%)`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, SIZE, SIZE);

  context.fillStyle = "white";
  context.font = `700 60px ${FONT}`;
  const lines = wrapText(title, (candidate) => context.measureText(candidate).width <= SIZE - 2 * MARGIN, 4);
  const lineHeight = 68;
  lines.forEach((line, index) => context.fillText(line, MARGIN, SIZE - 110 - (lines.length - 1 - index) * lineHeight));
  context.globalAlpha = 0.85;
  context.font = `500 26px ${FONT}`;
  context.fillText(`♪ ${appName}`, MARGIN, SIZE - MARGIN);

  // A JPEG: as a PNG the gradient takes about 360 KB a song.
  const jpeg = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 });
  return new Uint8Array(await jpeg.arrayBuffer());
}
