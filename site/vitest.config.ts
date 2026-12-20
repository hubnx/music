/** The tests' own config: vite.config.ts imports @hubnx/web-parts, TypeScript in node_modules, which Node won't load
 * outside Vite's runner (hence `--configLoader runner` in package.json's scripts), and the tests need none of the build. */
import { defineConfig } from "vitest/config";

// The watchdog first: a test worker whose vitest died ends itself (tests/helpers/orphan-watchdog.ts says why).
export default defineConfig({ test: { include: ["tests/**/*.test.ts"], setupFiles: ["tests/helpers/orphan-watchdog.ts"],
  // 20 s, not vitest's 5: tests run under taskpolicy -b and a busy Mac slows them.
  testTimeout: 20_000 } });
