/**
 * The graphics cards as Chromium sees them, for a report's details (feedback.ts › feedbackDetails). Known before setup
 * runs, so a report from a computer setup refused still says what it has: two reports of 2026-12-12 said only
 * "unsupported_computer", and the engine, which names the computer, never started on either.
 */

// PCI vendor ids, the only name `app.getGPUInfo("basic")` gives on every system; the card itself is its device id.
const VENDORS: Record<number, string> = {
  0x10de: "NVIDIA", 0x1002: "AMD", 0x1022: "AMD", 0x8086: "Intel", 0x106b: "Apple", 0x1414: "Microsoft", 0x5143: "Qualcomm",
};

/** One entry of `app.getGPUInfo("basic")`'s `gpuDevice`; Windows adds the driver, newer Chromium the card's name. */
export interface GraphicsDevice {
  vendorId?: number;
  deviceId?: number;
  deviceString?: string;
  driverVersion?: string;
}

const hex = (id: number) => id.toString(16).padStart(4, "0");

/** "NVIDIA 10de:2504, driver 32.0.15.6094; Intel 8086:a780", or "none seen". */
export function graphicsLine(devices: GraphicsDevice[]): string {
  const seen = devices.filter((device) => device.vendorId).map((device) => {
    const vendorId = device.vendorId!;
    const ids = `${hex(vendorId)}:${hex(device.deviceId ?? 0)}`;
    const name = device.deviceString?.trim() || VENDORS[vendorId] || "another maker";
    return `${name} ${ids}${device.driverVersion ? `, driver ${device.driverVersion}` : ""}`;
  });
  return seen.length ? seen.join("; ") : "none seen";
}

/** What `app.getGPUInfo("basic")` resolves to, read only for its devices. */
export function graphicsDevices(info: unknown): GraphicsDevice[] {
  const devices = (info as { gpuDevice?: unknown } | null)?.gpuDevice;
  return Array.isArray(devices) ? devices as GraphicsDevice[] : [];
}
