/**
 * The first week's songs, the beta's measure (its goal: 40% of testers make 5 songs in their first week):
 * counted from the first time the engine is ready on a library with no songs, kept in the settings, carried in a
 * feedback report's details, and asked about once the seven days have passed (the studio's check-in,
 * src/check-in.ts). The app sends nothing by itself: the count leaves only in a report the person sends. No
 * Electron here, so the tests run in plain Node.
 */
const DAY_MILLISECONDS = 24 * 60 * 60 * 1000;
const WEEK_DAYS = 7;

export interface FirstWeek {
  since: string; // when the engine was first ready, ISO
  songKeys: string[]; // each song made within the week, once: its takes, redos and restyles share its key
  takes: number; // every take finished within the week
  askedAt: string | null; // when the check-in was shown; it's shown once
}

export function startedWeek(now: Date): FirstWeek {
  return { since: now.toISOString(), songKeys: [], takes: 0, askedAt: null };
}

function daysSince(week: FirstWeek, now: Date): number {
  return (now.getTime() - Date.parse(week.since)) / DAY_MILLISECONDS;
}

/** The week with one more take counted while it lasts; the same week, unchanged, after it. */
export function withTake(week: FirstWeek, now: Date, take: { songKey: string }): FirstWeek {
  if (daysSince(week, now) >= WEEK_DAYS) return week;
  return { ...week, songKeys: week.songKeys.includes(take.songKey) ? week.songKeys : [...week.songKeys, take.songKey], takes: week.takes + 1 };
}

/** The check-in is due once the seven days have passed, until it has been shown. */
export function checkInDue(week: FirstWeek, now: Date): boolean {
  return week.askedAt === null && daysSince(week, now) >= WEEK_DAYS;
}

/** The line a report's details carry: "First week: 6 songs, 9 takes", with the day while it lasts. */
export function firstWeekLine(week: FirstWeek, now: Date): string {
  const songs = week.songKeys.length;
  const counted = `${songs} ${songs === 1 ? "song" : "songs"}, ${week.takes} ${week.takes === 1 ? "take" : "takes"}`;
  const day = Math.floor(daysSince(week, now)) + 1;
  return day > WEEK_DAYS ? `First week: ${counted}` : `First week so far (day ${day} of ${WEEK_DAYS}): ${counted}`;
}
