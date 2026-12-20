import { describe, expect, it, vi } from "vitest";
import { appCopy, bestTakeLine, failuresLine, feedbackBody, feedbackDetails, lineFixLine, numbersMessage, NUMBERS_SUBJECT, songTimeLine, type FeedbackReport, type FeedbackSystem, phoneLine } from "../electron/feedback.ts";
import { feedbackRequest, type MusicApi, type Song } from "../src/shared/app-api.ts";
import { PictureMaxChars } from "@hubnx/web-parts/feedback-report";
import { feedbackHandlers } from "../electron/feedback-handlers.ts";
import { openFeedback } from "../src/feedback-view.ts";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";

const system: FeedbackSystem = { version: "0.1.9", platform: "darwin", systemVersion: "15.7.1", arch: "arm64" };
const report: FeedbackReport = { topic: "feedback", kind: null, message: "  The slider jumps back.\nIt happens every time.  ", email: " ", details: null, locale: "en-US", theme: "dark" };

describe("a report as hubnx.com's route takes it", () => {
  it("names the app and its system, and takes its subject from the first line", () => {
    expect(feedbackBody(report, system)).toEqual({
      source: "app",
      app: { name: "music", version: "0.1.9", os: "macos", osVersion: "15.7.1", arch: "arm64" },
      subject: "The slider jumps back.",
      message: "The slider jumps back.\nIt happens every time.",
      context: { locale: "en-US", theme: "dark" },
    });
  });

  it("carries what's kind, the address and the details only when given", () => {
    const body = feedbackBody({ ...report, kind: "idea", email: "me@example.com", details: "Songbrew 0.1.9" }, system);
    expect(body).toMatchObject({ kind: "idea", email: "me@example.com", log: "Songbrew 0.1.9" });
    expect(feedbackRequest({ ...report, context: { locale: "en", theme: "light" }, url: "https://music.hubnx.com/feedback/" })).not.toHaveProperty("screenshot");
  });

  it("cuts a long first line to the route's 150 characters", () => {
    const subject = feedbackBody({ ...report, message: "x".repeat(400) }, system).subject as string;
    expect(subject).toHaveLength(150);
    expect(subject.endsWith("…")).toBe(true);
  });

  it("a song report says so in its subject, and carries only what the person typed", () => {
    const body = feedbackBody({ ...report, topic: "song_report", kind: "problem", message: "The second verse has a slur in it." }, system);
    expect(body).toEqual({
      source: "app",
      app: { name: "music", version: "0.1.9", os: "macos", osVersion: "15.7.1", arch: "arm64" },
      subject: "A song report",
      message: "The second verse has a slur in it.",
      kind: "problem",
      context: { locale: "en-US", theme: "dark" },
    });
  });

  it("says Windows as the route spells it", () => {
    expect(feedbackBody(report, { ...system, platform: "win32" }).app).toMatchObject({ os: "windows" });
  });
});

describe("the details about this computer", () => {
  it("say the app and where it came from, the system, the computer, how setup stands, the last song and the first week, nothing personal", () => {
    expect(feedbackDetails({ system, copy: "the website", computer: "Apple M3 Pro, 36 GB", graphics: "Apple 106b:0000", status: "ready", setup: "14 minutes, in 2 sittings", warnings: [],
      lastSong: { lengthSeconds: 171.3, secondsToMake: 53.4 }, firstWeek: "First week: 6 songs, 9 takes" }))
      .toBe("hubnx Music 0.1.9, from the website · macOS 15.7.1 · arm64\nComputer: Apple M3 Pro, 36 GB\nGraphics: Apple 106b:0000\nSong engine: ready\nSetup: 14 minutes, in 2 sittings\n"
        + "Last song: 171 s long, made in 53 s\nFirst week: 6 songs, 9 takes");
  });
});

describe("Send just my numbers", () => {
  it("is the fixed subject, then the counts, setup's running time, the computer and the copy, and nothing else", () => {
    const message = numbersMessage({ system, copy: "the Mac App Store", computer: "Apple M3 Pro, 36 GB", setup: "14 minutes, in 2 sittings",
      firstWeek: "First week: 6 songs, 9 takes", songTime: "typically 62 s for a 3-minute song (the last 5)",
      bestTake: "3 made in the background to compare, 2 offered, 1 played, singing 6 more lines in all; 4 sang only one more line and weren't offered",
      lineFix: "3 lines offered, 2 asked, 1 fixed", failures: "3; a report opened after one 1 time, sent 1", videos: null,
      phone: phoneLine({ sessions: 2, connected: 1, played: 3, saved: 1, noPhone: 1 }), locale: "zh-TW", theme: "dark" });
    expect(message).toBe("First-week numbers\nFirst week: 6 songs, 9 takes\nSetup: 14 minutes, in 2 sittings\n"
      + "Time per song: typically 62 s for a 3-minute song (the last 5)\nExtra takes: 3 made in the background to compare, 2 offered, 1 played, singing 6 more lines in all; 4 sang only one more line and weren't offered\n"
      + "Fix this line: 3 lines offered, 2 asked, 1 fixed\nFailures: 3; a report opened after one 1 time, sent 1\n"
      + "Send to your phone: 2 codes shown, 1 phone in, 3 songs played, 1 file saved; 1 time no phone reached it\nComputer: Apple M3 Pro, 36 GB\nhubnx Music 0.1.9, from the Mac App Store · macOS 15.7.1 · arm64\nLanguage and look: zh-TW, dark"); // all the route carries, shown
    expect(feedbackRequest({ kind: null, message, email: "", context: { locale: "en-US", theme: "light" } }).subject).toBe(NUMBERS_SUBJECT); // the digest counts it by this
    expect(feedbackBody({ ...report, message }, system)).not.toHaveProperty("screenshot");
  });

  it("says so when setup wasn't timed, on a copy set up before 0.1.34", () => {
    expect(numbersMessage({ system, copy: "the website", computer: null, setup: null, firstWeek: "First week: 0 songs, 0 takes", songTime: null,
      bestTake: bestTakeLine(undefined), lineFix: lineFixLine(undefined), failures: failuresLine(undefined), videos: null, phone: phoneLine(undefined), locale: "en-US", theme: "light" }))
      .toMatch(/Setup: not timed \(set up before 0\.1\.34\)\nTime per song: not timed \(no whole song in the library\)\nExtra takes: none yet\nComputer: not known yet/); // no Fix this line before a line was asked
  });

  it("name a store's copy, which runs and updates differently", () => {
    expect(appCopy({ windowsStore: true })).toBe("the Microsoft Store");
    expect(appCopy({ mas: true })).toBe("the Mac App Store");
    expect(appCopy({})).toBe("the website");
  });
});

describe("the numbers' lines on songs and the best take first", () => {
  const song = (secondsToMake: number, lengthSeconds: number, madeFrom: Song["madeFrom"] = null) =>
    ({ secondsToMake, lengthSeconds, madeFrom }) as Song;
  it("say how long a 3-minute song takes here, from the middle of the last five whole takes", () => {
    expect(songTimeLine([song(31, 90), song(60, 180), song(20, 60), song(62, 180), song(999, 180, { kind: "redo" } as never), song(80, 180), song(10, 180)]))
      .toBe("typically 62 s for a 3-minute song (the last 5)"); // redos left out; 62, 60, 60, 62, 80 → 62
    expect(songTimeLine([])).toBeNull();
  });

  it("count the best take first's work, from nothing yet", () => {
    expect(lineFixLine({ offered: 1, asked: 1, fixed: 1 })).toBe("1 line offered, 1 asked, 1 fixed");
    expect(lineFixLine(undefined)).toBeNull();
    expect(failuresLine(undefined)).toBeNull();
    expect(failuresLine({ failures: 2, opened: 2, sent: 1 })).toBe("2; a report opened after one 2 times, sent 1");
    expect(bestTakeLine(undefined)).toBe("none yet");
    expect(bestTakeLine({ extras: 1, offers: 1, played: 1, linesGained: 1, smallGains: 1 })).toBe("1 made in the background to compare, 1 offered, 1 played, singing 1 more line in all; 1 sang only one more line and wasn't offered");
  });
});

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const earlierPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";

it("main sends only its own window's current preview, once and only with the matching ID", async () => {
  const oversized = png.padEnd(PictureMaxChars + 1, "A");
  const sender = { mainFrame: {}, capturePage: vi.fn() };
  const event = { sender, senderFrame: sender.mainFrame } as unknown as IpcMainInvokeEvent;
  const post = vi.fn().mockResolvedValue("sent");
  const { capture, release, send } = feedbackHandlers({ webContents: sender, isDestroyed: () => false } as unknown as BrowserWindow, post);
  for (const foreign of [{ ...event, senderFrame: {} }, { ...event, sender: {} }]) {
    await expect(capture(foreign as IpcMainInvokeEvent)).rejects.toThrow();
    await expect(send(foreign as IpcMainInvokeEvent, report)).rejects.toThrow();
  }
  const image = { getSize: () => ({ width: 1 }), isEmpty: () => false, toDataURL: () => png };
  const resize = vi.fn().mockReturnThis();
  sender.capturePage.mockResolvedValueOnce({ ...image, getSize: () => ({ width: 800 }), resize,
    toDataURL: vi.fn().mockReturnValueOnce(oversized).mockReturnValueOnce(oversized).mockReturnValue(earlierPng) }).mockResolvedValue(image);
  const earlier = (await capture(event))!;
  expect(sender.capturePage).toHaveBeenCalledExactlyOnceWith();
  expect(resize.mock.calls).toEqual([[{ width: 600 }], [{ width: 450 }]]);
  const preview = (await capture(event))!;
  expect(preview.url).toBe(png);
  const draft = { ...report, pictureId: preview.id };
  for (const bad of [{ pictureId: earlier.id }, { pictureId: null }, { screenshot: png }, { topic: "song_report" }])
    await expect(send(event, { ...draft, ...bad })).rejects.toThrow();
  expect(post).not.toHaveBeenCalled();
  release(event, earlier.id);
  await send(event, draft);
  expect(post).toHaveBeenCalledOnce();
  expect(feedbackBody(post.mock.calls[0]![0], system).screenshot).toBe(preview.url);
  await expect(send(event, draft)).rejects.toThrow();
  const next = (await capture(event))!;
  release(event, next.id);
  await expect(send(event, { ...report, pictureId: next.id })).rejects.toThrow();

  // Text alone works whether capture failed or the person left the preview unticked.
  post.mockClear();
  sender.capturePage.mockRejectedValueOnce(new Error()).mockResolvedValueOnce({ ...image, isEmpty: () => true })
    .mockResolvedValueOnce({ ...image, toDataURL: () => oversized });
  for (const [index, expected] of [null, null, null, png].entries()) {
    expect((await capture(event))?.url ?? null).toBe(expected);
    expect(await send(event, report)).toBe("sent");
    expect(feedbackBody(post.mock.calls[index]![0], system)).not.toHaveProperty("screenshot");
  }
});

it("failure and song reports skip capture, and reopening releases a late picture without showing it", async ({ onTestFinished }) => {
  onTestFinished(() => { vi.unstubAllGlobals(); });
  vi.stubGlobal("document", { createElement: (tag: string) => ({
    tag, fields: {}, naturalWidth: 800, disabled: false, setAttribute() {}, remove() {}, removeAttribute: vi.fn(), focus() {}, setSelectionRange() {},
    querySelector: () => null,
    append(child: { tag: string; id?: string; fields: object } | string) {
      if (typeof child !== "string") Object.assign(this.fields, child.fields, { [child.id ?? child.tag]: child });
    },
  }) });
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("requestAnimationFrame", vi.fn((paint: FrameRequestCallback) => paint(0)));
  const replaceChildren = vi.fn();
  const dialog = Object.assign(new EventTarget(), { open: false, showModal() { dialog.open = true; }, replaceChildren }) as unknown as HTMLDialogElement;
  const close = () => { dialog.dispatchEvent(new Event("beforetoggle")); dialog.open = false; };
  const sendFeedback = vi.fn().mockResolvedValue("refused");
  let finish!: (picture: { id: string; url: string }) => void;
  const captureFeedbackPicture = vi.fn().mockReturnValueOnce(new Promise(resolve => { finish = resolve; })).mockResolvedValue({ id: "current", url: png });
  const api = { captureFeedbackPicture, releaseFeedbackPicture: vi.fn(), sendFeedback, feedbackDetails: async () => "logs", noteFailureReport: vi.fn() } as unknown as MusicApi;
  const submit = () => replaceChildren.mock.lastCall![0].onsubmit({ preventDefault() {} });

  const late = openFeedback(api, dialog);
  await Promise.resolve(); // past both frames, still waiting for capture
  expect(requestAnimationFrame).toHaveBeenCalledTimes(2);
  expect(captureFeedbackPicture).toHaveBeenCalledOnce();
  await openFeedback(api, dialog, { afterFailure: true, withDetails: true });
  expect(captureFeedbackPicture).toHaveBeenCalledOnce();
  expect(replaceChildren.mock.lastCall![0].fields).not.toHaveProperty("feedback-picture");
  close();
  await openFeedback(api, dialog, { withDetails: true, message: report.message });
  finish({ id: "earlier", url: earlierPng });
  await late;
  expect(api.releaseFeedbackPicture).toHaveBeenCalledExactlyOnceWith("earlier");
  expect(replaceChildren).toHaveBeenCalledTimes(3); // failure, close, ordinary feedback
  const { img, "feedback-picture": tick } = replaceChildren.mock.lastCall![0].fields;
  expect(img.src).toBe(png);
  expect(tick).toMatchObject({ disabled: true, checked: false });
  img.onload();
  await submit();
  tick.checked = true;
  await submit();
  tick.checked = false;
  sendFeedback.mockResolvedValueOnce("sent");
  const old = submit();
  await Promise.resolve(); // past the wait for logs, still waiting for Send
  expect(sendFeedback.mock.calls.map(([draft]) => draft.pictureId)).toEqual([undefined, "current", undefined]);
  expect(sendFeedback.mock.lastCall![0].details).toBe("logs");
  close();
  expect(api.releaseFeedbackPicture).toHaveBeenCalledWith("current");
  expect(img.removeAttribute).toHaveBeenCalledWith("src");
  await openFeedback(api, dialog, { topic: "song_report", message: report.message });
  await old;
  expect(replaceChildren).toHaveBeenCalledTimes(5);
  await submit();
  expect(sendFeedback.mock.lastCall![0]).toMatchObject({ topic: "song_report", details: null });
  expect(sendFeedback.mock.lastCall![0]).not.toHaveProperty("pictureId");
  expect(captureFeedbackPicture).toHaveBeenCalledTimes(2);
});
