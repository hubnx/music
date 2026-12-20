/**
 * Local computer details for feedback reports before setup finishes (electron/feedback.ts › feedbackDetails):
 * reads one bounded, single-line CPU model, total memory and available disk space on the data volume from Node's
 * os and fs modules, without Electron. Never reads or logs paths, hostnames, usernames, serials, raw errors or
 * CPU core inventories.
 */
import type { StatsFs } from "node:fs";
import { statfs } from "node:fs/promises";
import { cpus, totalmem } from "node:os";
import { gigabytes, wholeGigabytes } from "../src/format.ts";
import type { EngineStatus } from "../src/shared/app-api.ts";
import { words } from "../src/words.ts";
import { errorName, logError } from "./app-log.ts";

/** Upper bound on raw CPU model text scanned before sanitizing, so huge OS strings do bounded work. */
const LONGEST_RAW_CPU_MODEL = 200;

/** Upper bound on a CPU model string in a feedback report, so a malformed OS string can't bloat the preview. */
export const LONGEST_CPU_MODEL = 80;

/** Anything outside standard CPU brand characters becomes a space so paths, slashes and control codes can't pass through. */
const DISALLOWED_CPU_MODEL_CHARS = /[^A-Za-z0-9 ()@.,+\-_®™]/g;

type SafeLog = (event: string, ...about: unknown[]) => void;

export interface DiskSpaceSources {
  statfs?: (target: string) => Promise<Pick<StatsFs, "bavail" | "bsize">>;
  log?: SafeLog;
}

export interface ComputerDetailsSources extends DiskSpaceSources {
  cpus?: () => readonly { model?: unknown }[];
  totalmem?: () => number;
}

/** Available bytes on the volume holding `folder` (bavail × bsize, including 0), or null when unreadable or invalid.
 * Exported on its own so later cache and setup checks can reuse the same query and safe error logging. */
export async function availableDiskBytes(folder: string, sources: DiskSpaceSources = {}): Promise<number | null> {
  const readStatfs = sources.statfs ?? statfs;
  const log = sources.log ?? logError;
  try {
    const stats = await readStatfs(folder);
    if (
      !stats
      || !Number.isInteger(stats.bavail)
      || !Number.isInteger(stats.bsize)
      || stats.bavail < 0
      || stats.bsize <= 0
    ) {
      log("computer_disk_invalid");
      return null;
    }
    const bytes = stats.bavail * stats.bsize;
    if (!Number.isFinite(bytes) || bytes < 0) {
      log("computer_disk_invalid");
      return null;
    }
    return bytes;
  } catch (error) {
    log("computer_disk_unreadable", errorName(error));
    return null;
  }
}

/** Pre-setup computer summary from Node: trimmed single-line CPU model, rounded whole-GB total memory and free disk
 * space on `dataFolder`. Each reading fails independently and falls back to unknown. */
export async function localComputerDetails(dataFolder: string, sources: ComputerDetailsSources = {}): Promise<string> {
  const log = sources.log ?? logError;
  const cpu = readCpuModel(sources.cpus ?? cpus, log);
  const memory = readMemoryGigabytes(sources.totalmem ?? totalmem, log);
  const freeBytes = await availableDiskBytes(dataFolder, { ...(sources.statfs ? { statfs: sources.statfs } : {}), log });
  const text = words.computerDetails;
  return text.line(
    cpu ?? text.unknownCpu,
    memory !== null ? text.memory(memory) : text.unknownMemory,
    freeBytes !== null ? text.freeDisk(gigabytes(freeBytes)) : text.unknownFreeDisk,
  );
}

/** "Apple M3 Pro, 36 GB": the computer as the engine names it once ready. */
export function computerName(status: Extract<EngineStatus, { state: "ready" }>): string {
  return `${status.computer.name}, ${status.computer.memory_gb} GB`;
}

/** The computer line for feedback details: the engine's own summary when ready, or the local fallback before setup finishes. */
export async function computerForFeedback(
  status: EngineStatus,
  dataFolder: string,
  sources?: ComputerDetailsSources,
): Promise<string> {
  return status.state === "ready" ? computerName(status) : localComputerDetails(dataFolder, sources);
}

function readCpuModel(readCpus: NonNullable<ComputerDetailsSources["cpus"]>, log: SafeLog): string | null {
  try {
    const list = readCpus();
    if (Array.isArray(list)) {
      for (const entry of list) {
        const model = cleanCpuModel(entry?.model);
        if (model) return model;
      }
    }
    log("computer_cpu_unavailable");
    return null;
  } catch (error) {
    log("computer_cpu_unreadable", errorName(error));
    return null;
  }
}

function cleanCpuModel(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const singleLine = raw
    .slice(0, LONGEST_RAW_CPU_MODEL)
    .replace(DISALLOWED_CPU_MODEL_CHARS, " ")
    .replace(/ +/g, " ")
    .trim();
  if (!singleLine) return null;
  if (singleLine.length <= LONGEST_CPU_MODEL) return singleLine;
  return `${singleLine.slice(0, LONGEST_CPU_MODEL - 1).trimEnd()}…`;
}

function readMemoryGigabytes(readTotalmem: NonNullable<ComputerDetailsSources["totalmem"]>, log: SafeLog): number | null {
  try {
    const bytes = readTotalmem();
    if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) {
      log("computer_memory_invalid");
      return null;
    }
    const rounded = wholeGigabytes(bytes);
    if (!Number.isFinite(rounded) || rounded <= 0) {
      log("computer_memory_invalid");
      return null;
    }
    return rounded;
  } catch (error) {
    log("computer_memory_unreadable", errorName(error));
    return null;
  }
}
