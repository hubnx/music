/**
 * The example songs the home page plays (app/src/shared/app-api.ts › EXAMPLE_SONGS), from EXAMPLES_FOLDER below
 * (scripts/example-songs.ts encodes them), which the site's release uploads under /examples/.
 * Read at build time: a missing song stops the build, so the page never plays a file it doesn't carry. Run
 * directly, it prints the songs' paths, which the release uploads and its live check compares byte
 * for byte with what the site serves.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EXAMPLE_SONGS } from "../../app/src/shared/app-api.ts";

export const EXAMPLES_FOLDER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "local", "example-songs", "site");

export function exampleFiles(): string[] {
  return EXAMPLE_SONGS.map((song) => path.join(EXAMPLES_FOLDER, song.file));
}

export function renderExamples(): string {
  for (const file of exampleFiles()) {
    if (!existsSync(file)) throw new Error(`EXAMPLE_MISSING: ${file}; make it with \`pnpm examples\` (scripts/example-songs.ts)`);
  }
  return EXAMPLE_SONGS.map((song) => `<figure class="card example">
            <figcaption><strong>${song.title}</strong><span class="muted">${song.style}</span></figcaption>
            <audio controls preload="none" src="/examples/${song.file}"></audio>
          </figure>`).join("\n          ");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(exampleFiles().join("\n"));
