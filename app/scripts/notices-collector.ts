/**
 * A Vite plugin for each of the app's builds (the window, the main process, the preload): the packages the build read,
 * with their notices, written to dist/notices/<build>.json for app-notices.ts, which makes the one licenses list the
 * app and the website show. It reads module ids as the shared licenses page does (@hubnx/web-parts/licenses › shippedPackages),
 * so a package in the app is listed because the bundle used it, never because someone remembered it.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { shippedPackages } from "@hubnx/web-parts/licenses";

interface BuildContext { getModuleIds(): IterableIterator<string> }

export function noticesCollector(build: "window" | "main" | "preload", distFolder: string) {
  const read = new Set<string>();
  return {
    name: "music-notices-collector",
    apply: "build" as const,
    buildEnd(this: BuildContext) {
      for (const id of this.getModuleIds()) read.add(id);
    },
    closeBundle() {
      mkdirSync(path.join(distFolder, "notices"), { recursive: true });
      writeFileSync(path.join(distFolder, "notices", `${build}.json`), JSON.stringify(shippedPackages(read), null, 1));
    },
  };
}
