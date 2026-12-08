/**
 * The demo video and its still (engine/demo_video.py makes both, into DEMO_VIDEO_FOLDER below), which the site's
 * release uploads under /video/: the stores' reviewers and the README link it. A missing file stops the deploy, so a
 * link already sent never breaks. Run directly, it prints the files' paths, which the release uploads and its live
 * check compares byte for byte with what the site serves.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEMO_VIDEO_FOLDER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "local", "demo-video", "site");

export function demoVideoFiles(): string[] {
  const files = ["songbrew-demo.mp4", "songbrew-demo.jpg"].map((name) => path.join(DEMO_VIDEO_FOLDER, name));
  for (const file of files) {
    if (!existsSync(file)) throw new Error(`DEMO_VIDEO_MISSING: ${file}; make it with engine/demo_video.py (its top says how)`);
  }
  return files;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(demoVideoFiles().join("\n"));
