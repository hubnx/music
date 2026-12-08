/**
 * The example songs as the website serves them: each of app-api.ts › EXAMPLE_SONGS found in the kept takes that
 * engine/example_songs.py made (by its title in their picks.json) and encoded to MP3 at 128 kb/s, tagged, into
 * examples.ts › EXAMPLES_FOLDER, which the site's release uploads under /examples/. Run after the example songs are
 * made again:
 *
 *   pnpm examples
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { APP_NAME, EXAMPLE_SONGS } from "../../app/src/shared/app-api.ts";
import { EXAMPLES_FOLDER } from "../src/examples.ts";

const kept = path.dirname(EXAMPLES_FOLDER);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const picks = JSON.parse(readFileSync(path.join(kept, "picks.json"), "utf8")) as { title: string; kept: string }[];
  rmSync(EXAMPLES_FOLDER, { recursive: true, force: true }); // each run replaces its own folder
  mkdirSync(EXAMPLES_FOLDER, { recursive: true });
  for (const example of EXAMPLE_SONGS) {
    const pick = picks.find((candidate) => candidate.title === example.title);
    if (!pick) throw new Error(`EXAMPLE_NOT_MADE: "${example.title}" isn't in ${path.join(kept, "picks.json")}`);
    execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-i", path.join(kept, pick.kept), "-codec:a", "libmp3lame", "-b:a", "128k",
      "-metadata", `title=${example.title}`, "-metadata", `artist=Made with ${APP_NAME}`, path.join(EXAMPLES_FOLDER, example.file)]);
    console.log(`${example.file}: ${pick.kept}`);
  }
}
