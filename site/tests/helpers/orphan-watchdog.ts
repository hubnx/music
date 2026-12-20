import {Worker} from 'node:worker_threads';

/**
 * Ends a test worker whose vitest has died. Vitest runs test files in child processes; when its main process is
 * killed or crashes, a child busy in a test never notices, and on 2026-12-20 twelve such orphans held a build Mac at
 * full CPU for 38 minutes, stopping every other build.
 *
 * A busy main thread can't run a timer, and the worker ignores SIGTERM, so the watch runs in a thread of its own:
 * every 3 seconds it compares the process's parent with the one it started under, and once vitest is gone it kills
 * its own process. One watch per process (the marker is in the environment, which every test file in the process
 * shares); unref'd, so it never keeps a finished worker alive.
 *
 * Use: copy this file into the app (tests/helpers/orphan-watchdog.ts) and list it FIRST in vitest's `setupFiles`.
 */
const Mark = 'HUBNX_ORPHAN_WATCHDOG';

if (process.env[Mark] !== String(process.pid)) {
  process.env[Mark] = String(process.pid);
  const watch = new Worker(
    `const {workerData} = require('node:worker_threads');
     setInterval(() => { if (process.ppid !== workerData.parent) process.kill(workerData.self, 'SIGKILL'); }, 3000);`,
    {eval: true, workerData: {parent: process.ppid, self: process.pid}},
  );
  watch.unref();
}
