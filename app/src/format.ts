/** How numbers read in the window: lengths as 3:15, sizes in GB (in MB when small), dates as Nov 2. */

export function songLength(seconds: number): string {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export const BYTES_PER_GIGABYTE = 1024 ** 3;

export function gigabytes(bytes: number): string {
  return `${(bytes / BYTES_PER_GIGABYTE).toFixed(1)} GB`;
}

/** Whole binary gigabytes, rounded like setup's memory display. */
export function wholeGigabytes(bytes: number): number {
  return Math.round(bytes / BYTES_PER_GIGABYTE);
}

/** What something takes on disk: in MB below a gigabyte, rounded up, so a little never reads as 0.0 GB. */
export function diskSize(bytes: number): string {
  return bytes < BYTES_PER_GIGABYTE ? `${Math.ceil(bytes / 1024 ** 2)} MB` : gigabytes(bytes);
}

export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function elapsed(seconds: number): string {
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}
