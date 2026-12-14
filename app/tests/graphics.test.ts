import { describe, expect, it } from "vitest";
import { graphicsDevices, graphicsLine } from "../electron/graphics.ts";

// A report from a computer setup refused says what graphics it has (electron/graphics.ts; 2026-12-12's two reports).
describe("the graphics line in a report's details", () => {
  it("names each card's maker, its ids and its driver where Windows gives one", () => {
    expect(graphicsLine([{ vendorId: 0x10de, deviceId: 0x2504, driverVersion: "32.0.15.6094" }, { vendorId: 0x8086, deviceId: 0xa780 }]))
      .toBe("NVIDIA 10de:2504, driver 32.0.15.6094; Intel 8086:a780");
  });

  it("prefers the card's own name where Chromium gives it, and says when it knows the maker by id only", () => {
    expect(graphicsLine([{ vendorId: 0x10de, deviceId: 0x2504, deviceString: "NVIDIA GeForce RTX 3060" }, { vendorId: 0x1234, deviceId: 1 }]))
      .toBe("NVIDIA GeForce RTX 3060 10de:2504; another maker 1234:0001");
  });

  it("says none were seen rather than leaving the line out", () => {
    expect(graphicsLine([])).toBe("none seen");
    expect(graphicsLine(graphicsDevices({ auxAttributes: {} }))).toBe("none seen");
    expect(graphicsLine(graphicsDevices(null))).toBe("none seen");
  });
});
