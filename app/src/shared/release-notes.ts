/**
 * What each version changes, in a person's words: 1–4 lines a version, newest first (docs/features/distribution.md ›
 * Decided: *Updates people can see*). Whoever makes a change writes its version's lines; a review
 * checks they're plain before the release, editing them here. The one place they're kept, read by:
 * - the window's *What's new* (src/whats-new-view.ts), before a found version installs and once on a new version's
 *   first open (electron/main.ts › whatsNew);
 * - the updates' feeds: scripts/package.ts writes the last FEED_VERSIONS into each (`feedText`) and
 *   electron/updates.ts reads them back (`notesFromFeed`), so a copy sees what's coming before it installs;
 * - the stores' *What's new* (`storeWhatsNew`, read by the stores' release tools);
 * - GitHub's Releases, from launch.
 * The packaging refuses a version with no lines here (RELEASE_NOTES_MISSING). A version's date is its release tag's.
 */
export interface ReleaseNote {
  version: string; // X.Y.Z
  lines: string[];
}

// Each line reaches every copy and both stores' What's new, so it's true for all of them or names whose copy it's
// about: a store copy has no Check for updates, which its store's listing would otherwise promise.
export const RELEASE_NOTES: readonly ReleaseNote[] = [
  {
    version: "0.1.53",
    lines: [
      "Settings › About now links to hubnx Music's open-source code on GitHub.",
      "A phone that opens a code already used now gets a page that looks like the rest of Send to your phone.",
    ],
  },
  {
    version: "0.1.52",
    lines: [
      "When a computer can't make songs, setup now says so plainly, with what it needs, instead of saying setup didn't finish.",
      "A failure report now says which graphics card the computer has, and why setup stopped.",
    ],
  },
  {
    version: "0.1.51",
    lines: [
      "On a tall window, Make song now sits right under the last field, and stays at the foot only when the fields scroll.",
      "Feedback marked as an idea no longer includes this computer's details unless you tick them.",
      "When takes come out with almost no singing, the note has its own Send feedback button.",
      "Send just my numbers reads more plainly, and no longer says no songs were made when you made some and deleted them.",
    ],
  },
  {
    version: "0.1.50",
    lines: [
      "A cleaner look: every screen now shares one set of sizes, spacing and buttons.",
      "A song's buttons sit in two labelled groups, Remake and Save and share, and Make song stays in view at the foot of the composer.",
      "The lyrics choice now reads Write for me, My lyrics or No singing.",
    ],
  },
  {
    version: "0.1.49",
    lines: [
      "hubnx Music is open source now: its code is on GitHub for anyone to read, check and improve.",
      "Before your first song, the lyrics column says what will appear there.",
    ],
  },
  {
    version: "0.1.48",
    lines: [
      "Microsoft Store copy: setup now finishes. Before, it stopped while getting Python ready.",
      "With a keyboard or a screen reader, you keep your place when another take arrives.",
      "Setup no longer stops on a slow connection when a download pauses for a moment.",
    ],
  },
  {
    version: "0.1.47",
    lines: [
      "On a Mac, an update reopens the app where it was: behind your other windows if you were working elsewhere.",
    ],
  },
  {
    version: "0.1.46",
    lines: [
      "Open-source licenses are now in the app, offline: Settings › About › Licenses.",
    ],
  },
  {
    version: "0.1.45",
    lines: [
      "Songbrew is now hubnx Music. Same app, same songs, and nothing downloads again.",
    ],
  },
  {
    version: "0.1.44",
    lines: [
      "Lyrics now light up closer to when they're sung, in the app and in the videos you save.",
    ],
  },
  {
    version: "0.1.43",
    lines: [
      "When Songbrew can't follow most of a take's words, the lines it did hear now light up as the song plays.",
      "Songbrew now notices more reliably when a take comes out with no singing, and makes another.",
    ],
  },
  {
    version: "0.1.42",
    lines: [
      "When Songbrew can't follow most of a take's words, it now says so above the lyrics instead of showing nothing.",
    ],
  },
  {
    version: "0.1.41",
    lines: [
      "Fix this line: when a line marked Not sung is sung elsewhere in the song, one press puts it back from the song's own singing.",
    ],
  },
  {
    version: "0.1.40",
    lines: [
      "Send to your phone: play your songs with the lyrics lit and save them to your phone, over your own Wi-Fi.",
    ],
  },
  {
    version: "0.1.39",
    lines: [
      "Songs are ready a little sooner on graphics cards with less than 16 GB of memory.",
    ],
  },
  {
    version: "0.1.38",
    lines: [
      "Save a song as a phone-shaped video, its lyrics lit as they're sung, to send or post anywhere.",
      "Lines sung in Arabic, Hebrew, Russian or Greek are no longer marked Not sung by mistake.",
    ],
  },
  {
    version: "0.1.37",
    lines: [
      "When making a song fails twice in a row, Songbrew offers to send a report, and shows exactly what goes before anything is sent.",
      "Setup now says plainly when a computer has less than the 16 GB of memory Songbrew needs.",
    ],
  },
  {
    version: "0.1.36",
    lines: [
      "Songbrew no longer stops after the first song on graphics cards with 8 GB of memory.",
    ],
  },
  {
    version: "0.1.35",
    lines: [
      "While your first take plays, Songbrew can make another in the background and tell you if it sings more of the lyrics.",
      "Send just my numbers now includes how long songs take on your computer.",
    ],
  },
  {
    version: "0.1.34",
    lines: [
      "After a week, or any time in Settings, you can send just your numbers in one press, after seeing exactly what goes.",
    ],
  },
  {
    version: "0.1.33",
    lines: [
      "Songbrew is on its way to the Mac App Store, for Macs with Apple chips.",
    ],
  },
  {
    version: "0.1.32",
    lines: [
      "After each update, Songbrew shows what changed the first time it opens.",
      "If you got Songbrew from our website, you can check for updates in Settings and see what's new before installing.",
    ],
  },
  {
    version: "0.1.31",
    lines: [
      "Lyrics light up in time in more songs, including parts the music engine couldn't time on its own.",
      "Lines of \"oohs\" and \"yeahs\" are no longer marked as not sung.",
      "Skipped lines in Korean, Japanese and Chinese songs are marked more reliably.",
    ],
  },
];

// Short enough to read at a glance in the window, and well inside the stores' limits however many versions a
// store's What's new gathers (STORE_LIMITS). VS Code's long notes after each update drew searches for how to stop
// them.
export const MOST_LINES = 4;
export const LONGEST_LINE = 140;
// The feed's notes reach back this many versions, so a copy that skipped some still sees what each changed; a copy
// further behind sees the newest ten. Each feed is read by every copy every six hours: a few kilobytes at most.
export const FEED_VERSIONS = 10;
// What each store's What's new holds, in characters (Partner Center's release notes; App Store Connect's whatsNew).
export const STORE_LIMITS = { microsoft: 1500, apple: 4000 } as const;

const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

/** Whether `text` is a version these notes can compare (X.Y.Z). */
export function isVersion(text: unknown): text is string {
  return typeof text === "string" && VERSION.test(text);
}

/** Below zero when `one` is the older version, above when it's the newer, zero when they're the same. */
export function compareVersions(one: string, other: string): number {
  const parts = (version: string) => {
    const match = VERSION.exec(version);
    if (!match) throw new Error(`RELEASE_VERSION_UNREADABLE: ${version}`);
    return match.slice(1).map(Number);
  };
  const [a, b] = [parts(one), parts(other)];
  return a.map((part, index) => part - b[index]!).find((difference) => difference !== 0) ?? 0;
}

/** The versions after `version`, newest first: what a found update brings to a copy at `version`. */
export function notesAfter(notes: readonly ReleaseNote[], version: string): ReleaseNote[] {
  return notes.filter((note) => compareVersions(note.version, version) > 0).sort((one, other) => compareVersions(other.version, one.version));
}

/** What's new on the first open of `version`: every version after the one this copy last opened, up to `version`;
 * only `version`'s own for a copy that kept no record of it (opened before 0.1.32). Nothing on a version opened
 * before, or on an older one opened after a newer (a downgrade). */
export function notesSince(notes: readonly ReleaseNote[], opened: string | null, version: string): ReleaseNote[] {
  return notes.filter((note) => compareVersions(note.version, version) <= 0
    && (opened === null ? compareVersions(note.version, version) === 0 : compareVersions(note.version, opened) > 0))
    .sort((one, other) => compareVersions(other.version, one.version));
}

/** On `version`'s first studio in a window: its What's new (notesSince), and the version to record as opened, or
 * null to leave the record as it is. The record is only ever raised: an older copy opened on the same data (a
 * downgrade, or a Mac copy left beside the one in Applications) would otherwise make the newer repeat its news
 * (review, 2026-11-13). An unreadable record counts as none. */
export function whatsNewOnOpen(notes: readonly ReleaseNote[], recorded: unknown, version: string): { notes: ReleaseNote[]; record: string | null } {
  const opened = isVersion(recorded) ? recorded : null;
  if (opened !== null && compareVersions(version, opened) <= 0) return { notes: [], record: null };
  return { notes: notesSince(notes, opened, version), record: version };
}

/** The feed's notes for `version` (electron-builder's releaseInfo.releaseNotes): its own lines and the versions
 * before it, FEED_VERSIONS in all, as "## 0.1.32" followed by "- " lines, which read plainly in the feed too. */
export function feedText(notes: readonly ReleaseNote[], version: string): string {
  if (!notes.some((note) => note.version === version)) {
    throw new Error(`RELEASE_NOTES_MISSING: ${version} has no lines in app/src/shared/release-notes.ts; write what it changes first`);
  }
  return notesSince(notes, "0.0.0", version).slice(0, FEED_VERSIONS)
    .map((note) => [`## ${note.version}`, ...note.lines.map((line) => `- ${line}`)].join("\n")).join("\n\n");
}

/** Back from a feed's notes (feedText), as electron-updater hands them over: whatever isn't in that shape is left
 * out, so a feed without notes, or of another shape, gives none and the update goes on without What's new. */
export function notesFromFeed(text: unknown): ReleaseNote[] {
  if (typeof text !== "string") return [];
  const notes: ReleaseNote[] = [];
  for (const line of text.split("\n")) {
    const version = /^## (\d+\.\d+\.\d+)\s*$/.exec(line)?.[1];
    if (version) notes.push({ version, lines: [] });
    else if (line.startsWith("- ") && line.slice(2).trim()) notes.at(-1)?.lines.push(line.slice(2).trim());
  }
  return notes.filter((note) => note.lines.length > 0);
}

/** A store's What's new for `version`: the lines of every version after the one the store has, newest first, as
 * bullets; the oldest left out when they'd pass the store's limit. Only `version`'s own when the store's is unknown. */
export function storeWhatsNew(notes: readonly ReleaseNote[], live: string | null, version: string, limit: number): string {
  const lines = notesSince(notes, live, version).flatMap((note) => note.lines).map((line) => `• ${line}`);
  if (!lines.length) throw new Error(`RELEASE_NOTES_MISSING: no lines for ${version} after ${live ?? "the store's"} in app/src/shared/release-notes.ts`);
  while (lines.length > 1 && lines.join("\n").length > limit) lines.pop();
  return lines.join("\n");
}
