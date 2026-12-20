/**
 * Feedback the person sends from the app, to Hub Nexus's own feedback service, as Hub Nexus Write's
 * goes: kept for the team to read and mailed by hubnx.com (decided 2026-11-04: feedback done as
 * www.hubnx.com does it, mailed through its SES; hubnx.com opened the route to
 * Songbrew). It carries what the person writes and, only if they tick it, the details they were shown
 * (feedbackDetails, then the end of the app's logs) and, separately, the window picture they chose.
 * No Electron here, so the tests and scripts/check-feedback.ts run in plain Node.
 */
import { APP_NAME, FEEDBACK_LIMITS, FEEDBACK_URL, feedbackRequest, SONG_REPORT_SUBJECT, type BestTakeCounts, type FailureCounts, type FeedbackResult, type LineFixCounts, type PhoneCounts, type VideoCounts, type FeedbackTopic, type Song } from "../src/shared/app-api.ts";
import { errorName, logError } from "./app-log.ts";
import { logsForFeedback } from "./feedback-logs.ts";

export interface FeedbackReport {
  topic: FeedbackTopic;
  screenshot?: string;
  kind: "problem" | "idea" | null;
  message: string;
  email: string; // empty: no answer wanted
  details: string | null; // feedbackDetails' text, if the person ticked it
  locale: string;
  theme: "light" | "dark";
}

export interface FeedbackSystem {
  version: string;
  platform: NodeJS.Platform;
  systemVersion: string;
  arch: string;
}

/** The request's body: the report, the app's version and this computer's system. */
export function feedbackBody(report: FeedbackReport, system: FeedbackSystem): Record<string, unknown> {
  return feedbackRequest({
    kind: report.kind, message: report.message, email: report.email,
    context: { locale: report.locale, theme: report.theme },
    app: { version: system.version, os: OS_NAMES[system.platform] ?? "linux", osVersion: system.systemVersion, arch: system.arch },
    log: report.details,
    ...(report.topic === "song_report" ? { subject: SONG_REPORT_SUBJECT } : report.screenshot && { screenshot: report.screenshot }),
  });
}

const OS_NAMES: Partial<Record<NodeJS.Platform, string>> = { darwin: "macos", win32: "windows", linux: "linux" };
// As a person writes them, in the text the person reads before sending (review gate 3, 2026-11-14).
const SYSTEM_NAMES: Partial<Record<NodeJS.Platform, string>> = { darwin: "macOS", win32: "Windows", linux: "Linux" };

/** Sends it; a refusal or no answer is said, never thrown, so the window can tell the person. */
export async function sendFeedback(report: FeedbackReport, system: FeedbackSystem, url = FEEDBACK_URL): Promise<FeedbackResult> {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(feedbackBody(report, system)),
      signal: AbortSignal.timeout(20_000),
    });
    if (response.ok) return "sent";
    logError("feedback_refused", response.status);
    return response.status === 429 ? "too_many" : "refused";
  } catch (error) {
    logError("feedback_unreachable", errorName(error));
    return "unreachable";
  }
}

/** Where this copy came from: a store's copy runs and updates differently (the Microsoft Store's inside its
 * package, the Mac App Store's in its sandbox), so a report says which. */
export type AppCopy = "the website" | "the Microsoft Store" | "the Mac App Store";

export function appCopy(store: { windowsStore?: boolean; mas?: boolean }): AppCopy {
  return store.windowsStore ? "the Microsoft Store" : store.mas ? "the Mac App Store" : "the website";
}

/** What "Include details about this computer" adds, shown to the person before they send it: the
 * app and where it came from, the system and the computer, how setup stands, how long the last song took,
 * and the first week's count (first-week.ts › firstWeekLine). */
export function feedbackDetails(facts: {
  system: FeedbackSystem;
  copy: AppCopy;
  computer: string | null; // "Apple M3 Pro, 36 GB", from the engine
  graphics: string; // graphics.ts › graphicsLine: known before setup, unlike the computer
  status: string; // "ready", "setting up: models", "failed: engine_stopped"
  setup: string | null; // setup-time.ts › setupTimeLine
  warnings: string[];
  lastSong: { lengthSeconds: number; secondsToMake: number } | null;
  firstWeek: string | null;
}): string {
  const { system, copy, computer, graphics, status, setup, warnings, lastSong, firstWeek } = facts;
  return [
    appLine(system, copy),
    `Computer: ${computer ?? "not known yet"}`,
    `Graphics: ${graphics}`,
    `Song engine: ${status}`,
    ...(setup ? [`Setup: ${setup}`] : []),
    ...(warnings.length ? [`Warnings: ${warnings.join(", ")}`] : []),
    ...(lastSong ? [`Last song: ${Math.round(lastSong.lengthSeconds)} s long, made in ${Math.round(lastSong.secondsToMake)} s`] : []),
    ...(firstWeek ? [firstWeek] : []),
  ].join("\n");
}

/** *Send just my numbers*: the whole message, shown word for word before
 * it's sent, as the proof that nothing else goes. Its first line, the route's subject, is fixed, so Hub Nexus's
 * weekly digest counts these apart from written feedback. No idea, lyric, name, path or address. */
export const NUMBERS_SUBJECT = "First-week numbers";

export function numbersMessage(facts: { system: FeedbackSystem; copy: AppCopy; computer: string | null; setup: string | null; firstWeek: string;
  songTime: string | null; bestTake: string; lineFix: string | null; failures: string | null; videos: string | null; phone: string | null; locale: string; theme: "light" | "dark" }): string {
  return [
    NUMBERS_SUBJECT,
    facts.firstWeek,
    `Setup: ${facts.setup ?? "not timed (set up before 0.1.34)"}`,
    // How long a song takes, from the songs still in the library: none there needn't mean none made (the test chat,
    // 2026-12-09: "First week: 6 songs" above "Songs: none made yet").
    `Time per song: ${facts.songTime ?? "not timed (no whole song in the library)"}`,
    `Extra takes: ${facts.bestTake}`, // "the best take first" is our name for it, which the person never saw
    ...(facts.lineFix ? [`Fix this line: ${facts.lineFix}`] : []), // once the button was shown: before, the person hasn't met it
    ...(facts.failures ? [`Failures: ${facts.failures}`] : []), // once one happened
    ...(facts.videos ? [`Lyric videos: ${facts.videos}`] : []), // once one was made
    ...(facts.phone ? [`Send to your phone: ${facts.phone}`] : []), // once a code was shown
    `Computer: ${facts.computer ?? "not known yet"}`,
    appLine(facts.system, facts.copy),
    // Every report carries these two (feedbackBody › context), so the message says them: nothing goes unshown (review, 2026-11-14).
    `Language and look: ${facts.locale}, ${facts.theme}`,
  ].join("\n");
}

/** How long songs take here, for the numbers: the middle of the last five whole takes, scaled to a 3-minute song, so
 * "about a minute on an M3 Pro" becomes a measure per chip from the beta's own computers (decided 2026-11-14).
 * `songs` newest first, as the library lists them; null with none made whole. */
export function songTimeLine(songs: Song[]): string | null {
  const whole = songs.filter((song) => song.madeFrom === null && song.secondsToMake > 0 && song.lengthSeconds > 0).slice(0, 5);
  if (!whole.length) return null;
  const perThreeMinutes = whole.map((song) => (song.secondsToMake / song.lengthSeconds) * 180).sort((one, other) => one - other);
  return `typically ${Math.round(perThreeMinutes[Math.floor(perThreeMinutes.length / 2)]!)} s for a 3-minute song (the last ${whole.length === 1 ? "one" : whole.length})`;
}

/** The best take first's counts, for its retro (app-api.ts › BestTakeCounts), in words the person reads before sending
 * (the test chat, 2026-12-09: "0 one-line gains not offered" read as the engine's talk). */
export function bestTakeLine(counts: BestTakeCounts | undefined): string {
  const { extras, offers, played, linesGained, smallGains } = { extras: 0, offers: 0, played: 0, linesGained: 0, smallGains: 0, ...counts };
  if (!extras) return "none yet";
  return `${extras} made in the background to compare, ${offers} offered, ${played} played, singing ${linesGained} more ${linesGained === 1 ? "line" : "lines"} in all; `
    + `${smallGains} sang only one more line and ${smallGains === 1 ? "wasn't" : "weren't"} offered`;
}

export function videosLine(counts: VideoCounts | undefined): string | null {
  const { made, larger, tagOff } = { made: 0, larger: 0, tagOff: 0, ...counts };
  if (!made) return null;
  return `${made} made, ${larger} larger, ${tagOff} without the tag`;
}

/** Send to your phone's counts, for its retro (app-api.ts › PhoneCounts): how often it's used, whether phones get in,
 * and how often none could (blocked networks). */
export function phoneLine(counts: PhoneCounts | undefined): string | null {
  const { sessions, connected, played, saved, noPhone } = { sessions: 0, connected: 0, played: 0, saved: 0, noPhone: 0, ...counts };
  if (!sessions) return null;
  return `${sessions} ${sessions === 1 ? "code" : "codes"} shown, ${connected} ${connected === 1 ? "phone" : "phones"} in, ${played} ${played === 1 ? "song" : "songs"} played, `
    + `${saved} ${saved === 1 ? "file" : "files"} saved; ${noPhone} ${noPhone === 1 ? "time" : "times"} no phone reached it`;
}

export function failuresLine(counts: FailureCounts | undefined): string | null {
  const { failures, opened, sent } = { failures: 0, opened: 0, sent: 0, ...counts };
  if (!failures) return null;
  return `${failures}; a report opened after one ${opened} ${opened === 1 ? "time" : "times"}, sent ${sent}`;
}

export function lineFixLine(counts: LineFixCounts | undefined): string | null {
  const { offered, asked, fixed } = { offered: 0, asked: 0, fixed: 0, ...counts };
  if (!offered) return null; // once the button was shown: before, the person hasn't met it
  return `${offered} ${offered === 1 ? "line" : "lines"} offered, ${asked} asked, ${fixed} fixed`;
}

/** "Songbrew 0.1.34, from the website · macOS 26.1 · arm64": which copy, and where it runs, in a person's words (the
 * route's own field spells the system its way: OS_NAMES). */
function appLine(system: FeedbackSystem, copy: AppCopy): string {
  return `${APP_NAME} ${system.version}, from ${copy} · ${SYSTEM_NAMES[system.platform] ?? system.platform} ${system.systemVersion} · ${system.arch}`;
}

/** The details, then the end of the app's logs in the room the route leaves (FEEDBACK_LIMITS.longestDetails),
 * with the songs, and the folders their files are in, to leave out. */
export async function detailsWithLogs(details: string, logsFolder: string, songs: Song[], songsFolders: string[]): Promise<string> {
  const logs = await logsForFeedback(logsFolder, songs, songsFolders, FEEDBACK_LIMITS.longestDetails - details.length - 2);
  return logs ? `${details}\n\n${logs}` : details;
}
