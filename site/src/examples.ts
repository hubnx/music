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

// Both drawn once; the row's class shows one (styles.css › .example.playing), so the script swaps no markup.
const PLAY_ICONS = `<svg class="icon-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" /></svg><svg class="icon-pause" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /></svg>`;

export function renderExamples(): string {
  for (const file of exampleFiles()) {
    if (!existsSync(file)) throw new Error(`EXAMPLE_MISSING: ${file}; make it with \`pnpm examples\` (scripts/example-songs.ts)`);
  }
  // Our own play rows, as the app's setup screen shows them (the browser's own players read 0:00 / 0:00
  // in grey); home.ts plays them. Without scripts, each row's link still opens its song.
  return EXAMPLE_SONGS.map((song) => `<li class="example">
            <a class="play" href="/examples/${song.file}" data-title="${song.title}" aria-label="Play ${song.title}">${PLAY_ICONS}</a>
            <span class="example-name"><strong>${song.title}</strong><span class="muted">${song.style}</span></span>
            <span class="example-time muted"></span>
          </li>`).join("\n          ");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(exampleFiles().join("\n"));
