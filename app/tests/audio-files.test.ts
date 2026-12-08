import * as lame from "@breezystack/lamejs";
import { describe, expect, it } from "vitest";
import { MP3_KILOBITS_PER_SECOND, mp3Bytes, mp3Frames, wavBytes, type Samples } from "../src/audio-files.ts";

function tone(seconds: number, sampleRate = 48_000): Samples {
  const length = seconds * sampleRate;
  const left = Float32Array.from({ length }, (_, index) => Math.sin((2 * Math.PI * 440 * index) / sampleRate) * 0.5);
  const right = Float32Array.from({ length }, (_, index) => Math.sin((2 * Math.PI * 660 * index) / sampleRate) * 0.5);
  return { channels: [left, right], sampleRate };
}

describe("WAV", () => {
  it("writes a 16-bit PCM file a player reads", () => {
    const file = new DataView(wavBytes(tone(1)).buffer);
    const text = (offset: number) => String.fromCharCode(...Array.from({ length: 4 }, (_, index) => file.getUint8(offset + index)));
    expect([text(0), text(8), text(12), text(36)]).toEqual(["RIFF", "WAVE", "fmt ", "data"]);
    expect(file.getUint16(20, true)).toBe(1); // PCM
    expect(file.getUint16(22, true)).toBe(2); // stereo
    expect(file.getUint32(24, true)).toBe(48_000);
    expect(file.getUint16(34, true)).toBe(16);
    expect(file.getUint32(40, true)).toBe(48_000 * 4);
    expect(file.byteLength).toBe(44 + 48_000 * 4);
  });

  it("clamps samples beyond full scale instead of wrapping them", () => {
    const file = new DataView(wavBytes({ channels: [Float32Array.of(2, -2, 0.5)], sampleRate: 8000 }).buffer);
    expect([file.getInt16(44, true), file.getInt16(46, true), file.getInt16(48, true)]).toEqual([32767, -32768, 16384]);
  });
});

describe("MP3", () => {
  it("encodes frames at the bitrate set", () => {
    const file = mp3Bytes(tone(2), lame);
    expect(file[0]).toBe(0xff); // an MP3 frame begins with its sync bits
    expect((file[1]! & 0xe0)).toBe(0xe0);
    const expected = (MP3_KILOBITS_PER_SECOND * 1000 * 2) / 8;
    expect(file.length).toBeGreaterThan(expected * 0.9);
    expect(file.length).toBeLessThan(expected * 1.2);
  });

  it("encodes one channel too", () => {
    expect(mp3Bytes({ channels: [tone(1).channels[0]!], sampleRate: 48_000 }, lame).length).toBeGreaterThan(10_000);
  });
});

describe("an MP3 split into frames, for a video's sound", () => {
  it("finds every frame LAME wrote, with the rate and channels, covering the song", () => {
    const seconds = 2;
    const sampleRate = 48_000;
    const tone = Float32Array.from({ length: seconds * sampleRate }, (_, index) => Math.sin(index / 20) * 0.3);
    const file = mp3Bytes({ channels: [tone, tone], sampleRate }, lame);
    const { frames, sampleRate: rate, channels } = mp3Frames(file);
    expect(rate).toBe(sampleRate);
    expect(channels).toBe(2);
    expect(frames.reduce((total, frame) => total + frame.length, 0)).toBe(file.length); // every byte in a frame
    expect(frames.length * 1152 / sampleRate).toBeGreaterThanOrEqual(seconds);
  });
});
