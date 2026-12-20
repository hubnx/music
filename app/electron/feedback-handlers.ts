import { PictureMaxChars } from "@hubnx/web-parts/feedback-report";
import { setTimeout as delay } from "node:timers/promises";
import type { BrowserWindow, IpcMainInvokeEvent, NativeImage } from "electron";
import { FEEDBACK_LIMITS, type FeedbackDraft, type FeedbackResult } from "../src/shared/app-api.ts";
import { logError } from "./app-log.ts";
import type { FeedbackReport } from "./feedback.ts";

function pictureUrl(image: NativeImage): string | null {
  let width = image.getSize().width;
  while (!image.isEmpty()) {
    const url = image.toDataURL();
    if (!url.startsWith("data:image/png;base64,") || url.endsWith(",")) return null;
    if (url.length <= PictureMaxChars) return url;
    width = Math.floor(width * 0.75);
    if (!width) break;
    image = image.resize({ width }); // Electron preserves the aspect ratio
  }
  return null;
}

/** Only the window's main frame can capture or send. Capture returns the PNG preview URL and the ID used to send that same picture. */
export function feedbackHandlers(window: BrowserWindow, post: (report: Omit<FeedbackReport, "locale">) => Promise<FeedbackResult>) {
  let opening: string | null = null;
  let screenshot: string | null = null;
  function clear() {
    opening = null;
    screenshot = null;
  }
  function verify(event: IpcMainInvokeEvent) {
    if (window.isDestroyed() || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame)
      throw new Error("foreign feedback request");
  }
  return {
    clear,
    async capture(event: IpcMainInvokeEvent) {
      verify(event);
      clear();
      const id = crypto.randomUUID();
      opening = id;
      try {
        const image = await Promise.race([window.webContents.capturePage(), delay(1500, null, { ref: false })]);
        if (opening !== id) return null;
        screenshot = image && pictureUrl(image);
        if (screenshot) return { id, url: screenshot };
      } catch {
        // Never log an exception that could quote the picture.
      }
      logError("feedback_picture_unavailable");
      return null;
    },
    release(event: IpcMainInvokeEvent, id: unknown) {
      verify(event);
      if (opening === id) clear();
    },
    async send(event: IpcMainInvokeEvent, draft: unknown) {
      verify(event);
      if (!isFeedbackDraft(draft)) throw new Error("not feedback");
      const { pictureId, ...report } = draft;
      const id = opening;
      if (pictureId !== undefined && (report.topic !== "feedback" || pictureId !== id || !screenshot))
        throw new Error("invalid feedback picture");
      const result = await post(pictureId && screenshot ? { ...report, screenshot } : report);
      if (result === "sent" && opening === id) clear();
      return result;
    },
  };
}

function isFeedbackDraft(value: unknown): value is FeedbackDraft {
  const draft = value as Partial<FeedbackDraft> | null;
  return typeof draft === "object" && draft !== null
    && !("screenshot" in draft) && (draft.pictureId === undefined || typeof draft.pictureId === "string")
    && (draft.topic === "feedback" || draft.topic === "song_report")
    && (draft.kind === null || draft.kind === "problem" || draft.kind === "idea")
    && typeof draft.message === "string" && draft.message.length <= FEEDBACK_LIMITS.longestMessage
    && typeof draft.email === "string" && draft.email.length <= FEEDBACK_LIMITS.longestEmail
    && (draft.details === null || (typeof draft.details === "string" && draft.details.length <= FEEDBACK_LIMITS.longestDetails))
    && (draft.theme === "light" || draft.theme === "dark");
}
