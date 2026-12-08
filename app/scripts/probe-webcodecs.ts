/**
 * Which video and sound encoders this computer's Electron offers (scripts/webcodecs-probe/main.cjs), for the lyric
 * video: run here for the Mac; GitHub's Ubuntu and Windows run the same through .github/workflows/webcodecs-probe.yml.
 *
 *   pnpm exec node scripts/probe-webcodecs.ts
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { appFolder, electronEnvironment, electronProgram } from "./start.ts";

const run = spawnSync(electronProgram(), [path.join(appFolder, "scripts", "webcodecs-probe", "main.cjs")], { env: electronEnvironment(), encoding: "utf8" });
const line = run.stdout.split("\n").find((each) => each.startsWith("WEBCODECS "));
if (!line) {
  console.error(`the probe printed nothing: ${run.stderr.slice(-2000)}`);
  process.exit(1);
}
console.log(JSON.stringify(JSON.parse(line.slice("WEBCODECS ".length)), null, 1));
