/**
 * Setup's running time (electron/setup-time.ts), which *Send just my numbers* reports: counted as clock time, a setup
 * resumed days later would read as days, and the beta's read of where people are lost would be wrong, silently.
 */
import { expect, it } from "vitest";
import { NO_SETUP_TIME, setupTimeLine, startedApp, withStatus } from "../electron/setup-time.ts";
import type { EngineStatus } from "../src/shared/app-api.ts";

const at = (seconds: number) => new Date(Date.UTC(2026, 10, 17, 9) + seconds * 1000);
const step = (name: "code" | "packages" | "models" | "loading"): EngineStatus =>
  ({ state: "setting_up", step: name, steps: ["code", "packages", "models", "loading"], fraction: null, bytes: null, totalBytes: null });
const ready: EngineStatus = { state: "ready", computer: { name: "Apple M3 Pro", memory_gb: 36 } as never, warnings: [] };
const stopped: EngineStatus = { state: "failed", error: "download_failed", detail: "" };

it("sums the time setup ran, from its progress, and finishes at the models' load", () => {
  let time = withStatus(NO_SETUP_TIME, step("code"), at(0));
  for (let second = 5; second <= 600; second += 5) time = withStatus(time, step("models"), at(second));
  time = withStatus(time, step("loading"), at(605));
  expect(time).toMatchObject({ runs: 1, finished: true });
  expect(time.seconds).toBe(605);
  expect(withStatus(time, step("models"), at(9999))).toBe(time); // kept as it was once done
  expect(setupTimeLine(time)).toBe("10 minutes, in 1 sitting");
});

it("counts a setup resumed days later by its running time, in two runs", () => {
  const later = 3 * 24 * 3600; // pressed again three days on
  let time = NO_SETUP_TIME;
  for (let second = 0; second <= 120; second += 5) time = withStatus(time, step("models"), at(second)); // progress every few seconds
  time = withStatus(time, stopped, at(125)); // the download stopped
  for (let second = later; second <= later + 60; second += 5) time = withStatus(time, step("models"), at(second));
  time = withStatus(time, ready, at(later + 65));
  expect(time).toMatchObject({ runs: 2, finished: true, seconds: 190 });
});

it("counts no more than five minutes across a gap: the app quit, or the computer slept", () => {
  let time = withStatus(NO_SETUP_TIME, step("models"), at(0));
  time = withStatus(time, step("models"), at(8 * 3600)); // asleep overnight mid-download
  expect(time.seconds).toBe(300); // minutes, never the night's hours
  time = startedApp({ ...time, lastSeen: at(8 * 3600).toISOString() }); // quit, then opened again
  time = withStatus(time, step("models"), at(9 * 3600));
  expect(time).toMatchObject({ runs: 2, seconds: 300 });
});

it("counts a step that says nothing for a few minutes, as installing the recognizer does", () => {
  let time = withStatus(NO_SETUP_TIME, step("packages"), at(0));
  time = withStatus(time, step("packages"), at(240)); // one event, then four quiet minutes
  time = withStatus(time, step("loading"), at(250));
  expect(time).toMatchObject({ seconds: 250, finished: true });
});

it("says nothing for a copy set up before the time was kept, and that a setup isn't over", () => {
  expect(setupTimeLine(undefined)).toBeNull();
  expect(setupTimeLine(NO_SETUP_TIME)).toBeNull();
  expect(setupTimeLine({ seconds: 20, runs: 1, lastSeen: null, finished: false })).toBe("under a minute, in 1 sitting, not finished");
});
