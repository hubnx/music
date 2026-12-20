/**
 * Checks Songbrew's feedback against hubnx.com's live route without writing to it: every request asks
 * for a dry run (?dryRun=1), which makes every check and keeps, mails and counts nothing (hubnx's
 * Platform session, 2026-11-04). A report as the app builds it must pass, also with details as long as the app
 * allows (FEEDBACK_LIMITS.longestDetails: the end of the app's logs fills them); a too-short one must not.
 *
 *   pnpm exec node scripts/check-feedback.ts
 */
import { feedbackBody, feedbackDetails, numbersMessage, NUMBERS_SUBJECT, type FeedbackReport, type FeedbackSystem } from "../electron/feedback.ts";
import { FEEDBACK_LIMITS, FEEDBACK_URL } from "../src/shared/app-api.ts";

const DRY_RUN = `${FEEDBACK_URL}?dryRun=1`;
const system: FeedbackSystem = { version: "0.0.0-check", platform: "darwin", systemVersion: "15.7.1", arch: "arm64" };
const report: FeedbackReport = {
  topic: "feedback",
  kind: "problem",
  message: "A check of the feedback form, sent as a dry run.\nThe slider jumped back to the start.",
  email: "",
  details: feedbackDetails({ system, copy: "the website", computer: "Apple M3 Pro, 36 GB", graphics: "Apple 106b:0000", status: "ready", setup: "14 minutes, in 2 sittings", warnings: [],
    lastSong: { lengthSeconds: 171, secondsToMake: 53 }, firstWeek: "First week so far (day 3 of 7): 4 songs, 6 takes" }),
  locale: "en-US",
  theme: "light",
};
const failures: string[] = [];

async function post(body: Record<string, unknown>): Promise<{ status: number; answer: unknown }> {
  const response = await fetch(DRY_RUN, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: response.status, answer: await response.json().catch(() => null) };
}

function check(passed: boolean, what: string): void {
  console.log(`${passed ? "ok" : "FAILED"}: ${what}`);
  if (!passed) failures.push(what);
}

const accepted = await post(feedbackBody(report, system));
check(accepted.status === 200 && JSON.stringify(accepted.answer) === JSON.stringify({ sent: false, dryRun: true }),
  `a report as the app sends it passes, sending nothing: ${accepted.status} ${JSON.stringify(accepted.answer)}`);
const screenshot = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const pictured = await post(feedbackBody({ ...report, screenshot }, system));
check(pictured.status === 200 && JSON.stringify(pictured.answer) === JSON.stringify({ sent: false, dryRun: true }),
  "a report with a synthetic one-pixel PNG passes, sending nothing");
// The longest details the app sends: the facts, then log lines up to the limit (feedback.ts › detailsWithLogs).
const logLine = "2026-11-16T10:00:00.000Z update_check_failed Error: net::ERR_INTERNET_DISCONNECTED";
const longest = `${report.details}\n\n--- app.log, its last lines ---\n`.padEnd(FEEDBACK_LIMITS.longestDetails, `${logLine}\n`);
const full = await post(feedbackBody({ ...report, details: longest }, system));
check(full.status === 200 && JSON.stringify(full.answer) === JSON.stringify({ sent: false, dryRun: true }),
  `a report with ${longest.length} characters of details passes, sending nothing: ${full.status} ${JSON.stringify(full.answer)}`);
const songReport = await post(feedbackBody({ ...report, topic: "song_report", details: null,
  message: "A check of Report this song, sent as a dry run: the second verse has a word that shouldn't be there." }, system));
check(songReport.status === 200 && JSON.stringify(songReport.answer) === JSON.stringify({ sent: false, dryRun: true }),
  `a song report as the app sends it passes, sending nothing: ${songReport.status} ${JSON.stringify(songReport.answer)}`);
// Send just my numbers, as the app sends it: no kind, no email, no details, its subject the fixed first line.
const numbersBody = feedbackBody({ ...report, kind: null, details: null, message: numbersMessage({ system, copy: "the website",
  computer: "Apple M3 Pro, 36 GB", setup: "14 minutes, in 2 sittings", firstWeek: "First week: 6 songs, 9 takes", songTime: "typically 62 s for a 3-minute song (the last 5)",
  bestTake: "3 made in the background to compare, 2 offered, 1 played, singing 6 more lines in all; 4 sang only one more line and weren't offered", lineFix: "3 lines offered, 2 asked, 1 fixed", failures: "3; a report opened after one 1 time, sent 1", videos: null,
  phone: "2 codes shown, 1 phone in, 3 songs played, 1 file saved; 1 time no phone reached it", locale: "en-US", theme: "light" }) }, system);
const numbers = await post(numbersBody);
check(numbers.status === 200 && JSON.stringify(numbers.answer) === JSON.stringify({ sent: false, dryRun: true }) && numbersBody.subject === NUMBERS_SUBJECT,
  `Send just my numbers passes, its subject "${NUMBERS_SUBJECT}", sending nothing: ${numbers.status} ${JSON.stringify(numbers.answer)}`);
const short = await post(feedbackBody({ ...report, message: "too short" }, system));
check(short.status === 400, `a message under 10 characters is refused: ${short.status}`);
if (failures.length) {
  console.error(`${failures.length} feedback checks failed`);
  process.exit(1);
}
console.log("feedback checks passed");
