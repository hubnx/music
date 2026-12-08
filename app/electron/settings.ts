/** The person's few settings, kept in a small JSON file: where songs go, a question declined, the first week's count,
 * the last version opened. */
import { readFile, rename, writeFile } from "node:fs/promises";
import type { FirstWeek } from "./first-week.ts";
import type { SetupTime } from "./setup-time.ts";
import type { BestTakeCounts, FailureCounts, LineFixCounts, PhoneCounts, VideoCounts } from "../src/shared/app-api.ts";
import { logError, errorName } from "./app-log.ts";

export interface Settings {
  songsFolder?: string;
  // The Mac App Store's copy only: the sandbox's bookmark for a songs folder the person picked, which opens it
  // again at each start (main.ts); Music › Songbrew needs none.
  songsFolderBookmark?: string;
  applicationsFolderDeclined?: boolean; // not to be asked again to move to Applications (applications-folder.ts)
  // From the first time the engine was ready on a library with no songs (first-week.ts); null where it already had
  // songs then, set up before 0.1.30 began counting, so never counted.
  firstWeek?: FirstWeek | null;
  // The newest version whose studio this copy showed, never lowered: What's new lists every version after it
  // (main.ts › whatsNew). Missing on a copy from before 0.1.32; a copy never used keeps its own version.
  openedVersion?: string;
  // How long setup ran, summed over its runs (setup-time.ts); missing on a copy set up before 0.1.34.
  setupTime?: SetupTime;
  // The computer as the engine last named it ("Apple M3 Pro, 36 GB"), for Send just my numbers: the first week's
  // check-in shows while the models load, before the engine names it again (main.ts).
  computer?: string;
  // When Send just my numbers was sent: it's sent once (main.ts).
  numbersSentAt?: string;
  // The best take first's counts, for its retro (app-api.ts › BestTakeCounts).
  bestTake?: BestTakeCounts;
  // Fix this line's counts, for its retro (app-api.ts › LineFixCounts).
  lineFix?: LineFixCounts;
  // Failures met and the reports from them, for the failure reports' retro (app-api.ts › FailureCounts).
  failures?: FailureCounts;
  // Lyric videos made, for their retro (app-api.ts › VideoCounts).
  videos?: VideoCounts;
  // Send to your phone's counts, for its retro (app-api.ts › PhoneCounts).
  phone?: PhoneCounts;
}

export async function readSettings(file: string): Promise<Settings> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as Settings;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") logError("settings_unreadable", file, errorName(error));
    return {};
  }
}

/** Written whole beside the file, then renamed over it: a write cut short never leaves half a file, which would
 * read as no settings at all (the songs folder lost). The caller keeps writes one after another (main.ts). */
export async function writeSettings(file: string, settings: Settings): Promise<void> {
  await writeFile(`${file}.writing`, JSON.stringify(settings, null, 2));
  await rename(`${file}.writing`, file);
}
