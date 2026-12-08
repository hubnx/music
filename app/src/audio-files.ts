/**
 * A song's sound, as decoded samples, turned into the files people share: WAV, written here, and
 * MP3, through LAME (@breezystack/lamejs), which the caller loads and hands in: the window loads it
 * from its own file (mp3-worker.ts), the tests from the package. Pure functions on samples, so the
 * tests run in plain Node.
 */
import type { Mp3Encoder } from "@breezystack/lamejs";

/** LAME's own file, beside the window's index.html: vite.config.ts puts it there, mp3-worker.ts loads it. */
export const LAME_FILE = "lamejs/lamejs.js";

/** What the MP3 encoding needs of LAME. */
export interface Lame {
  Mp3Encoder: typeof Mp3Encoder;
}

/** A good MP3 for sharing: 3 minutes is about 4 MB. */
export const MP3_KILOBITS_PER_SECOND = 192;
const MP3_SAMPLES_PER_FRAME = 1152; // LAME's frame, fed one at a time

export interface Samples {
  channels: Float32Array[]; // one or two, from -1 to 1
  sampleRate: number;
}

export function wavBytes({ channels, sampleRate }: Samples): Uint8Array {
  const frames = channels[0]?.length ?? 0;
  const bytesPerFrame = channels.length * 2;
  const file = new DataView(new ArrayBuffer(44 + frames * bytesPerFrame));
  const text = (offset: number, value: string) => [...value].forEach((character, index) => file.setUint8(offset + index, character.charCodeAt(0)));
  text(0, "RIFF");
  file.setUint32(4, 36 + frames * bytesPerFrame, true);
  text(8, "WAVE");
  text(12, "fmt ");
  file.setUint32(16, 16, true); // the format block's size
  file.setUint16(20, 1, true); // PCM
  file.setUint16(22, channels.length, true);
  file.setUint32(24, sampleRate, true);
  file.setUint32(28, sampleRate * bytesPerFrame, true);
  file.setUint16(32, bytesPerFrame, true);
  file.setUint16(34, 16, true); // bits per sample
  text(36, "data");
  file.setUint32(40, frames * bytesPerFrame, true);
  let offset = 44;
  for (let frame = 0; frame < frames; frame += 1) {
    for (const channel of channels) {
      file.setInt16(offset, toInt16(channel[frame] ?? 0), true);
      offset += 2;
    }
  }
  return new Uint8Array(file.buffer);
}

export function mp3Bytes({ channels, sampleRate }: Samples, lame: Lame): Uint8Array {
  const [left = new Int16Array(), right] = channels.map(toInt16Array);
  const encoder = new lame.Mp3Encoder(channels.length, sampleRate, MP3_KILOBITS_PER_SECOND);
  const parts: Uint8Array[] = [];
  for (let start = 0; start < left.length; start += MP3_SAMPLES_PER_FRAME) {
    const end = start + MP3_SAMPLES_PER_FRAME;
    parts.push(encoder.encodeBuffer(left.subarray(start, end), right?.subarray(start, end)));
  }
  parts.push(encoder.flush());
  const file = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    file.set(part, offset);
    offset += part.length;
  }
  return file;
}

/** An MP3 split into its frames, as a video's sound track takes them (lyric-video-encode.ts, where the computer has
 * no AAC encoder: Linux): MPEG-1 Layer III frames of 1152 samples each, found by their headers. */
export interface Mp3Frames {
  frames: Uint8Array[];
  sampleRate: number;
  channels: number;
}

const MP3_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]; // kbit/s, MPEG-1 Layer III
const MP3_SAMPLE_RATES = [44_100, 48_000, 32_000];

export function mp3Frames(file: Uint8Array): Mp3Frames {
  const frames: Uint8Array[] = [];
  let sampleRate = 0;
  let channels = 0;
  let offset = 0;
  while (offset + 4 <= file.length) {
    const [first, second, third, fourth] = [file[offset]!, file[offset + 1]!, file[offset + 2]!, file[offset + 3]!];
    // A frame's header: eleven set bits, then MPEG-1 (11) and Layer III (01).
    if (first !== 0xff || (second & 0xfe) !== 0xfa) {
      offset += 1; // an ID3 tag or stray bytes before the first frame: skipped
      continue;
    }
    const bitrate = MP3_BITRATES[third >> 4] ?? 0;
    const rate = MP3_SAMPLE_RATES[(third >> 2) & 0b11] ?? 0;
    if (!bitrate || !rate) {
      offset += 1;
      continue;
    }
    const length = Math.floor((144_000 * bitrate) / rate) + ((third >> 1) & 1);
    if (offset + length > file.length) break;
    frames.push(file.subarray(offset, offset + length));
    sampleRate = rate;
    channels = (fourth >> 6) === 0b11 ? 1 : 2;
    offset += length;
  }
  return { frames, sampleRate, channels };
}

function toInt16(sample: number): number {
  const clamped = Math.max(-1, Math.min(1, sample));
  return clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
}

function toInt16Array(channel: Float32Array): Int16Array {
  return Int16Array.from(channel, toInt16);
}
