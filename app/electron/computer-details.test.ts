/**
 * Pre-setup computer details for feedback reports (electron/computer-details.ts): guards the local fallback
 * before setup finishes, independent failure handling, privacy (no paths, hosts, users, serials, raw errors or
 * CPU inventory), the exported disk query, log size budgeting, log redaction, ready bypass and unchanged
 * numbers / song-report shapes.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BYTES_PER_GIGABYTE } from "../src/format.ts";
import { FEEDBACK_LIMITS, SONG_REPORT_SUBJECT, type EngineStatus, type Song } from "../src/shared/app-api.ts";
import { logError, startAppLog } from "./app-log.ts";
import {
  availableDiskBytes,
  computerForFeedback,
  localComputerDetails,
  LONGEST_CPU_MODEL,
  type ComputerDetailsSources,
} from "./computer-details.ts";
import {
  bestTakeLine,
  detailsWithLogs,
  failuresLine,
  feedbackBody,
  feedbackDetails,
  lineFixLine,
  numbersMessage,
  NUMBERS_SUBJECT,
  phoneLine,
  type FeedbackReport,
  type FeedbackSystem,
} from "./feedback.ts";

const GIB = BYTES_PER_GIGABYTE;
const system: FeedbackSystem = { version: "0.1.53", platform: "win32", systemVersion: "10.0.22631", arch: "x64" };
const failedSetup: EngineStatus = { state: "failed", error: "unsupported_computer", detail: "no supported graphics card" };
const readyStatus: EngineStatus = {
  state: "ready",
  computer: { kind: "apple", name: "Apple M3 Pro", memory_gb: 36 },
  warnings: [],
};

const tempFolders: string[] = [];

function makeTempDir(prefix: string): string {
  const folder = mkdtempSync(path.join(tmpdir(), prefix));
  tempFolders.push(folder);
  return folder;
}

afterEach(() => {
  for (const folder of tempFolders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe("availableDiskBytes (exported disk query)", () => {
  it("computes available bytes as bavail * bsize, including zero", async () => {
    const log = vi.fn();
    expect(await availableDiskBytes("/data", { statfs: async () => ({ bavail: 10_485_760, bsize: 4096 }), log })).toBe(40 * GIB);
    expect(await availableDiskBytes("/data", { statfs: async () => ({ bavail: 0, bsize: 4096 }), log })).toBe(0);
    expect(log).not.toHaveBeenCalled();
  });

  it("rejects invalid statfs values and logs only a safe event code", async () => {
    const log = vi.fn();
    for (const bad of [
      { bavail: -1, bsize: 4096 },
      { bavail: 0.5, bsize: 4096 },
      { bavail: 100, bsize: 0 },
      { bavail: 100, bsize: 4096.5 },
      { bavail: Number.NaN, bsize: 4096 },
      { bavail: Number.POSITIVE_INFINITY, bsize: 4096 },
      { bavail: 1e308, bsize: 4096 },
    ]) {
      expect(await availableDiskBytes("/Users/alice/secret/Songbrew", { statfs: async () => bad, log })).toBeNull();
    }
    expect(log).toHaveBeenCalledTimes(7);
    for (const call of log.mock.calls) expect(call).toEqual(["computer_disk_invalid"]);
  });

  it("handles an inaccessible volume without leaking paths, usernames or raw error text", async () => {
    const log = vi.fn();
    const error = Object.assign(new Error("EACCES: permission denied, statfs '/Users/alice/Library/Application Support/Songbrew'"), { code: "EACCES" });
    expect(await availableDiskBytes("/Users/alice/Library/Application Support/Songbrew", { statfs: async () => { throw error; }, log })).toBeNull();
    expect(log.mock.calls).toEqual([["computer_disk_unreadable", "Error EACCES"]]);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/alice|Songbrew|permission denied|statfs/);
  });
});

describe("localComputerDetails", () => {
  it("formats a trimmed, bounded, single-line CPU model, rounded memory and free disk without CPU inventory", async () => {
    const log = vi.fn();
    const sources: ComputerDetailsSources = {
      cpus: () => [
        { model: "  Intel(R)  Core(TM)\ti7-12700H\r\nCPU @ 2.30GHz  " },
        { model: "Intel(R) Core(TM) i7-12700H CPU @ 2.30GHz" },
        { model: "Intel(R) Core(TM) i7-12700H CPU @ 2.30GHz" },
        { model: "Intel(R) Core(TM) i7-12700H CPU @ 2.30GHz" },
      ],
      totalmem: () => 15.6 * GIB, // rounds to 16 GB like song-engine.ts › NEEDS_SETUP
      statfs: async () => ({ bavail: 11_141_120, bsize: 4096 }), // 42.5 GiB
      log,
    };
    const line = await localComputerDetails("/Users/alice/Songbrew", sources);
    expect(line).toBe("Intel(R) Core(TM) i7-12700H CPU @ 2.30GHz, 16 GB memory, 42.5 GB free");
    expect(line).not.toMatch(/[\r\n\t]|4 cores|x4|alice|Songbrew/i);
    expect(log).not.toHaveBeenCalled();

    expect(await localComputerDetails("/data", { ...sources, totalmem: () => 15.4 * GIB }))
      .toBe("Intel(R) Core(TM) i7-12700H CPU @ 2.30GHz, 15 GB memory, 42.5 GB free");

    const longModel = await localComputerDetails("/data", {
      ...sources,
      cpus: () => [{ model: `AMD Ryzen ${"X".repeat(150)}` }],
    });
    const cpuPart = longModel.split(", ")[0]!;
    expect(cpuPart.length).toBeLessThanOrEqual(LONGEST_CPU_MODEL);
    expect(cpuPart.endsWith("…")).toBe(true);
  });

  it("cuts raw CPU model at 200 characters and strips slashes, backslashes and control characters while keeping standard symbols", async () => {
    const base = { totalmem: () => 16 * GIB, statfs: async () => ({ bavail: 11_141_120, bsize: 4096 }) };

    const withPath = await localComputerDetails("/data", {
      ...base,
      cpus: () => [{ model: "Intel Core i7\n/Users/someone/x SN-1" }],
      log: vi.fn(),
    });
    expect(withPath).toBe("Intel Core i7 Users someone x SN-1, 16 GB memory, 42.5 GB free");
    expect(withPath).not.toMatch(/[/\\\r\n]/);

    const withSymbols = await localComputerDetails("/data", {
      ...base,
      cpus: () => [{ model: "Intel® Core™ i7-12700H (rev_1, +2) @ 2.30GHz\\C:\\bad\u0000\u001b[31m" }],
      log: vi.fn(),
    });
    expect(withSymbols).toBe("Intel® Core™ i7-12700H (rev_1, +2) @ 2.30GHz C bad 31m, 16 GB memory, 42.5 GB free");
    expect(withSymbols).not.toMatch(/[\\:\u0000-\u001f\u007f]/);

    const huge = await localComputerDetails("/data", {
      ...base,
      cpus: () => [{ model: "A".repeat(1_000_000) }],
      log: vi.fn(),
    });
    const hugeCpu = huge.split(", ")[0]!;
    expect(hugeCpu.length).toBeLessThanOrEqual(LONGEST_CPU_MODEL);
    expect(hugeCpu.endsWith("…")).toBe(true);

    const logPadded = vi.fn();
    const paddedBeyond200 = await localComputerDetails("/data", {
      ...base,
      cpus: () => [{ model: `${" ".repeat(200)}Intel Core i7` }],
      log: logPadded,
    });
    expect(paddedBeyond200).toBe("unknown CPU, 16 GB memory, 42.5 GB free");
    expect(logPadded.mock.calls).toEqual([["computer_cpu_unavailable"]]);
  });

  it("treats non-integer disk block counts as unknown free disk", async () => {
    const log = vi.fn();
    const line = await localComputerDetails("/data", {
      cpus: () => [{ model: "AMD Ryzen 5 5600" }],
      totalmem: () => 16 * GIB,
      statfs: async () => ({ bavail: 0.5, bsize: 4096 }),
      log,
    });
    expect(line).toBe("AMD Ryzen 5 5600, 16 GB memory, unknown free disk");
    expect(log.mock.calls).toEqual([["computer_disk_invalid"]]);
  });

  it("handles empty CPU list, blank CPU model and throwing cpus independently", async () => {
    const base = { totalmem: () => 16 * GIB, statfs: async () => ({ bavail: 5 * 262_144, bsize: 4096 }) }; // 5.0 GiB
    const logEmpty = vi.fn();
    expect(await localComputerDetails("/data", { ...base, cpus: () => [], log: logEmpty }))
      .toBe("unknown CPU, 16 GB memory, 5.0 GB free");
    expect(logEmpty.mock.calls).toEqual([["computer_cpu_unavailable"]]);

    const logBlank = vi.fn();
    expect(await localComputerDetails("/data", { ...base, cpus: () => [{ model: " \r\n\t " }], log: logBlank }))
      .toBe("unknown CPU, 16 GB memory, 5.0 GB free");
    expect(logBlank.mock.calls).toEqual([["computer_cpu_unavailable"]]);

    const logThrow = vi.fn();
    const cpuError = Object.assign(new Error("failed on host my-laptop.local for alice"), { code: "EPERM" });
    expect(await localComputerDetails("/data", { ...base, cpus: () => { throw cpuError; }, log: logThrow }))
      .toBe("unknown CPU, 16 GB memory, 5.0 GB free");
    expect(logThrow.mock.calls).toEqual([["computer_cpu_unreadable", "Error EPERM"]]);
  });

  it("reports zero free disk space as 0.0 GB free rather than unknown", async () => {
    const log = vi.fn();
    const line = await localComputerDetails("/data", {
      cpus: () => [{ model: "AMD Ryzen 5 5600" }],
      totalmem: () => 16 * GIB,
      statfs: async () => ({ bavail: 0, bsize: 4096 }),
      log,
    });
    expect(line).toBe("AMD Ryzen 5 5600, 16 GB memory, 0.0 GB free");
    expect(log).not.toHaveBeenCalled();
  });

  it("handles invalid or throwing memory and inaccessible volumes independently", async () => {
    const log = vi.fn();
    const diskError = Object.assign(new Error("ENOENT: no such file '/home/bob/Songbrew'"), { code: "ENOENT" });
    const line = await localComputerDetails("/home/bob/Songbrew", {
      cpus: () => [{ model: "Intel Core i5-1135G7" }],
      totalmem: () => 0,
      statfs: async () => { throw diskError; },
      log,
    });
    expect(line).toBe("Intel Core i5-1135G7, unknown memory, unknown free disk");
    expect(log.mock.calls).toEqual([
      ["computer_memory_invalid"],
      ["computer_disk_unreadable", "Error ENOENT"],
    ]);

    const logAllBad = vi.fn();
    const memError = Object.assign(new Error("mem fail SN-99999"), { code: "EIO" });
    const allBad = await localComputerDetails("/home/bob/Songbrew", {
      cpus: () => [],
      totalmem: () => { throw memError; },
      statfs: async () => ({ bavail: -5, bsize: 4096 }),
      log: logAllBad,
    });
    expect(allBad).toBe("unknown CPU, unknown memory, unknown free disk");
    expect(logAllBad.mock.calls).toEqual([
      ["computer_cpu_unavailable"],
      ["computer_memory_unreadable", "Error EIO"],
      ["computer_disk_invalid"],
    ]);
    expect(JSON.stringify(logAllBad.mock.calls)).not.toMatch(/bob|Songbrew|SN-99999|mem fail/);
  });
});

describe("pre-setup feedback composition end-to-end", () => {
  it("composes failing-setup computer details through feedbackDetails, detailsWithLogs and feedbackBody, and sends the exact preview only when included", async () => {
    const dataFolder = makeTempDir("music-pre-setup-data-");
    const logsFolder = path.join(dataFolder, "logs");
    startAppLog(logsFolder);
    const home = homedir();
    const songsFolder = path.join(home, "Music", "hubnx Music");
    const song: Song = {
      id: "Midnight train",
      title: "Midnight train",
      idea: "a quiet acoustic ballad about a midnight train ride",
      instrumental: false,
      lengthSeconds: 150,
      seed: 11,
      madeAt: "2026-12-20T00:00:00Z",
      secondsToMake: 40,
      lines: null,
      songKey: "k1",
      kept: false,
      lengthRaisedFrom: null,
      linesBeyondLength: 0,
      heard: null,
      mostlyUnheard: false,
      littleSinging: false,
      madeFrom: null,
      notFixedLines: [],
      text: {
        caption: "acoustic guitar, soft warm vocal",
        lyrics: "[Verse 1]\nRiding through the rain on a midnight train",
        bpm: 96,
        key: "G major",
        time_signature: "4",
        language: "en",
        length_seconds: 150,
      },
    };
    writeFileSync(path.join(logsFolder, "install.log"), [
      `Checking GPU in ${home}/AppData/Local/Songbrew`,
      `Skipping ${songsFolder}/Midnight train.flac`,
      "Riding through the rain on a midnight train",
      "unsupported_computer: no supported GPU found",
    ].join("\n"));

    // Simulate an inaccessible volume on paths.data while setup failed: errorName logs safely into app.log.
    const statError = Object.assign(new Error(`EACCES: permission denied, statfs '${dataFolder}'`), { code: "EACCES" });
    const computer = await computerForFeedback(failedSetup, dataFolder, {
      cpus: () => [{ model: "Intel(R) Core(TM) i7-12700H" }],
      totalmem: () => 16 * GIB,
      statfs: async () => { throw statError; },
      log: logError,
    });
    const baseDetails = feedbackDetails({
      system,
      copy: "the website",
      computer,
      graphics: "Intel 8086:46a6, driver 31.0.101.4502",
      status: `stopped (${failedSetup.error})`,
      setup: null,
      warnings: [],
      lastSong: null,
      firstWeek: null,
    });
    const shown = await detailsWithLogs(baseDetails, logsFolder, [song], [songsFolder]);

    expect(shown).toContain("Computer: Intel(R) Core(TM) i7-12700H, 16 GB memory, unknown free disk");
    expect(shown).toContain("Graphics: Intel 8086:46a6, driver 31.0.101.4502");
    expect(shown).toContain("Song engine: stopped (unsupported_computer)");
    expect(shown).toContain("computer_disk_unreadable Error EACCES");
    expect(shown).toContain("Checking GPU in ~/AppData/Local/Songbrew");
    expect(shown).toContain("Skipping <a song's file>");
    expect(shown).toContain("(1 left out: they held a song's words)");
    expect(shown).not.toContain("Riding through the rain on a midnight train");
    expect(shown).not.toContain(dataFolder);
    expect(shown).not.toContain("permission denied");
    expect(readFileSync(path.join(logsFolder, "app.log"), "utf8")).not.toContain(dataFolder);

    const baseReport: FeedbackReport = {
      topic: "feedback",
      kind: "problem",
      message: "This computer can't make songs yet. Setup stopped right away.",
      email: "",
      details: null,
      locale: "en-US",
      theme: "light",
    };
    const includedBody = feedbackBody({ ...baseReport, details: shown }, system);
    expect(includedBody.log).toBe(shown);

    const uncheckedBody = feedbackBody({ ...baseReport, details: null }, system);
    expect(uncheckedBody).not.toHaveProperty("log");
  });

  it("keeps the combined pre-setup details and logs within FEEDBACK_LIMITS.longestDetails", async () => {
    const logsFolder = makeTempDir("music-pre-setup-limit-");
    const big = Array.from({ length: 2000 }, (_, index) => `2026-12-20T10:00:00.000Z install step ${index} ${"x".repeat(40)}`).join("\n");
    writeFileSync(path.join(logsFolder, "app.log"), big);
    writeFileSync(path.join(logsFolder, "install.log"), big);
    writeFileSync(path.join(logsFolder, "engine.log"), big);

    const computer = await computerForFeedback(failedSetup, "/data", {
      cpus: () => [{ model: "A".repeat(200) }],
      totalmem: () => 32 * GIB,
      statfs: async () => ({ bavail: 20 * 262_144, bsize: 4096 }),
    });
    const details = feedbackDetails({
      system,
      copy: "the website",
      computer,
      graphics: "NVIDIA 10de:2504",
      status: "stopped (install_stopped)",
      setup: null,
      warnings: [],
      lastSong: null,
      firstWeek: null,
    });
    const shown = await detailsWithLogs(details, logsFolder, [], []);
    expect(shown.length).toBeLessThanOrEqual(FEEDBACK_LIMITS.longestDetails);
    expect(shown.startsWith(details)).toBe(true);
  });

  it("bypasses local queries completely once the engine is ready", async () => {
    const cpusSpy = vi.fn(() => [{ model: "Should Not Be Called" }]);
    const totalmemSpy = vi.fn(() => 16 * GIB);
    const statfsSpy = vi.fn(async () => ({ bavail: 100, bsize: 4096 }));
    const computer = await computerForFeedback(readyStatus, "/data", {
      cpus: cpusSpy,
      totalmem: totalmemSpy,
      statfs: statfsSpy,
    });
    expect(computer).toBe("Apple M3 Pro, 36 GB");
    expect(cpusSpy).not.toHaveBeenCalled();
    expect(totalmemSpy).not.toHaveBeenCalled();
    expect(statfsSpy).not.toHaveBeenCalled();
  });

  it("leaves Send just my numbers and Report this song unchanged", () => {
    const message = numbersMessage({
      system,
      copy: "the website",
      computer: null,
      setup: null,
      firstWeek: "First week: 0 songs, 0 takes",
      songTime: null,
      bestTake: bestTakeLine(undefined),
      lineFix: lineFixLine(undefined),
      failures: failuresLine(undefined),
      videos: null,
      phone: phoneLine(undefined),
      locale: "en-US",
      theme: "light",
    });
    expect(message).toContain("Computer: not known yet");
    expect(feedbackBody({ topic: "feedback", kind: null, message, email: "", details: null, locale: "en-US", theme: "light" }, system).subject)
      .toBe(NUMBERS_SUBJECT);

    const songReportBody = feedbackBody({
      topic: "song_report",
      kind: "problem",
      message: "The chorus had an unexpected word.",
      email: "",
      details: null,
      locale: "en-US",
      theme: "dark",
    }, system);
    expect(songReportBody.subject).toBe(SONG_REPORT_SUBJECT);
    expect(songReportBody).not.toHaveProperty("log");
  });
});

describe("words.ts navigator safety in Node", () => {
  it("loads cleanly without global navigator and keeps Mac/Windows platform text unchanged", async () => {
    const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    try {
      Object.defineProperty(globalThis, "navigator", { value: undefined, configurable: true, writable: true });
      vi.resetModules();
      const nodeWords = (await import("../src/words.ts")).words;
      expect(nodeWords.computerDetails.unknownCpu).toBe("unknown CPU");
      expect(nodeWords.song.showInFolder).toBe("Show in folder");
      expect(nodeWords.song.moveToTrash).toBe("Move to Trash");
      expect(nodeWords.phone.firewall).toBeNull();

      Object.defineProperty(globalThis, "navigator", { value: { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X)" }, configurable: true, writable: true });
      vi.resetModules();
      const macWords = (await import("../src/words.ts")).words;
      expect(macWords.song.showInFolder).toBe("Show in Finder");
      expect(macWords.song.moveToTrash).toBe("Move to Trash");
      expect(macWords.phone.firewall).toContain("If your Mac asks");

      Object.defineProperty(globalThis, "navigator", { value: { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" }, configurable: true, writable: true });
      vi.resetModules();
      const winWords = (await import("../src/words.ts")).words;
      expect(winWords.song.showInFolder).toBe("Show in folder");
      expect(winWords.song.moveToTrash).toBe("Move to Recycle Bin");
      expect(winWords.phone.firewall).toContain("Windows will ask");
    } finally {
      if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
      else Reflect.deleteProperty(globalThis, "navigator");
      vi.resetModules();
    }
  });
});
