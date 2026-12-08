/**
 * How long setup ran, for *Send just my numbers* and a report's details:
 * the time setup was actually running, summed over its runs, and how many runs it took, never the clock time from the
 * first press to the end, as a setup left and resumed days later would read as days. Setup runs while the window
 * shows its steps before the models' load (code, packages, models); its progress comes every few seconds, so a gap
 * longer than GAP_SECONDS (the app quit or the computer asleep) counts as no more than that. Done once it reaches the load or
 * is ready, and then kept as it was. No Electron here, so the tests run in plain Node.
 */
import type { EngineStatus } from "../src/shared/app-api.ts";

export interface SetupTime {
  seconds: number; // running, summed
  runs: number; // each time setup started or picked up again
  lastSeen: string | null; // the last progress of the run under way, ISO; null between runs
  finished: boolean;
}

export const NO_SETUP_TIME: SetupTime = { seconds: 0, runs: 0, lastSeen: null, finished: false };

// Long enough for steps that say nothing for a while (installing the recognizer, the engine's first start), short
// enough that a night asleep adds minutes, not hours (review, 2026-11-14: 60 s undercounted those steps).
const GAP_SECONDS = 300;

/** At the app's start: a run left under way when it last quit is over. */
export function startedApp(time: SetupTime): SetupTime {
  return time.lastSeen === null ? time : { ...time, lastSeen: null };
}

/** The record after the engine's status changes at `now`. */
export function withStatus(time: SetupTime, status: EngineStatus, now: Date): SetupTime {
  if (time.finished) return time;
  const running = status.state === "setting_up" && status.step !== "loading";
  const gap = time.lastSeen === null ? 0 : Math.min(Math.max(0, (now.getTime() - Date.parse(time.lastSeen)) / 1000), GAP_SECONDS);
  if (running) {
    return time.lastSeen === null
      ? { ...time, runs: time.runs + 1, lastSeen: now.toISOString() }
      : { ...time, seconds: time.seconds + gap, lastSeen: now.toISOString() };
  }
  if (time.lastSeen === null) return time;
  const done = status.state === "ready" || status.state === "setting_up"; // the models' load: setup's work is over
  return { ...time, seconds: time.seconds + gap, lastSeen: null, finished: done };
}

/** "14 minutes, in 2 sittings", or null for a copy set up before the time was kept (0.1.34). "Sittings", not "runs",
 * as a person reads it before sending (review gate 3, 2026-11-14). */
export function setupTimeLine(time: SetupTime | undefined): string | null {
  if (!time || time.runs === 0) return null;
  const minutes = Math.round(time.seconds / 60);
  const length = minutes < 1 ? "under a minute" : minutes === 1 ? "1 minute" : `${minutes} minutes`;
  const runs = time.runs === 1 ? "in 1 sitting" : `in ${time.runs} sittings`;
  return `${length}, ${runs}${time.finished ? "" : ", not finished"}`;
}
