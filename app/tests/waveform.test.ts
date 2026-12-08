import { describe, expect, it } from "vitest";
import { waveformBars } from "../src/waveform.ts";

describe("the waveform's bars", () => {
  it("follow the loudness, the loudest bar scaled to 1", () => {
    const quietThenLoud = Float32Array.from({ length: 1000 }, (_, index) => (index < 500 ? 0.1 : 0.8) * (index % 2 ? 1 : -1));
    const bars = waveformBars({ channels: [quietThenLoud], sampleRate: 1000 }, 10);
    expect(bars.length).toBe(10);
    expect(Math.max(...bars)).toBe(1);
    expect(bars[0]).toBeCloseTo(0.125, 3); // 0.1 against 0.8
    expect(bars[9]).toBe(1);
    expect(bars.slice(0, 5).every((bar) => bar < 0.2)).toBe(true);
    expect(bars.slice(5).every((bar) => bar === 1)).toBe(true);
  });

  it("averages the channels", () => {
    const left = new Float32Array(100).fill(0.5);
    const right = new Float32Array(100).fill(0);
    const bars = waveformBars({ channels: [left, right], sampleRate: 100 }, 4);
    expect(bars.every((bar) => bar === 1)).toBe(true); // every bar alike, so every bar is the loudest
  });

  it("is all zeros for silence or no sound", () => {
    expect([...waveformBars({ channels: [new Float32Array(50)], sampleRate: 50 }, 5)]).toEqual([0, 0, 0, 0, 0]);
    expect([...waveformBars({ channels: [], sampleRate: 50 }, 3)]).toEqual([0, 0, 0]);
  });
});
