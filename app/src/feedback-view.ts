/**
 * Feedback, written in the app and sent to Hub Nexus (electron/feedback.ts): what it's about, the
 * message, an address for an answer, and, if ticked, the details about this computer, shown as sent.
 * A song report is the same form with only the message and the address: nothing of the song goes.
 */
import { button, element } from "./dom.ts";
import { FEEDBACK_LIMITS, type FeedbackDraft, type FeedbackTopic, type MusicApi } from "./shared/app-api.ts";
import { words } from "./words.ts";

/** How the form opens: a song report; or with its kind picked, a message begun and the details ticked, as a
 * failed setup's *Send the log* and the first week's check-in open it. The person can change all of it. afterFailure:
 * opened from a failure, counted opened and, if sent, sent (FailureCounts). */
export interface FeedbackOpening {
  topic?: FeedbackTopic;
  kind?: "problem" | "idea";
  message?: string;
  withDetails?: boolean;
  afterFailure?: boolean;
}

export function openFeedback(api: MusicApi, dialog: HTMLDialogElement, opening: FeedbackOpening = {}): void {
  const topic = opening.topic ?? "feedback";
  const text = words.feedbackDialog;
  const report = topic === "song_report" ? words.reportDialog : null;
  const kind = (value: "problem" | "idea", label: string) => element("label", { className: "choice" },
    element("input", { type: "radio", name: "feedback-kind", value, checked: opening.kind === value, onchange: () => followKind(value) }), label);
  const message = element("textarea", { id: "feedback-message", rows: 5, maxLength: FEEDBACK_LIMITS.longestMessage, value: opening.message ?? "" });
  const email = element("input", { id: "feedback-email", type: "email", maxLength: FEEDBACK_LIMITS.longestEmail, autocomplete: "email" });
  const include = element("input", { id: "feedback-details", type: "checkbox" });
  const details = element("pre", { className: "detail feedback-details", hidden: true });
  const said = element("p", { className: "form-message", attributes: { "aria-live": "polite" } });
  const sendLabel = report?.send ?? text.send;
  const send = element("button", { type: "submit", className: "primary", textContent: sendLabel });

  // Fetched once, when first ticked, and shown once there; Send waits for it, so ticked details are never sent empty.
  let detailsLoaded: Promise<void> | null = null;
  const showDetails = () => {
    detailsLoaded ??= api.feedbackDetails().then((shown) => {
      details.textContent = shown;
    }, () => {
      include.checked = false; // they couldn't be gathered: the report goes without them
    });
    void detailsLoaded.then(() => {
      details.hidden = !include.checked;
    });
  };
  // The details follow what it's about until the person ticks or unticks them: an idea needs no logs, and a problem goes
  // back to how the form opened (the test chat, 2026-12-09: an idea from the check-in went with its logs ticked).
  let touched = false;
  const followKind = (value: "problem" | "idea") => {
    if (touched) return;
    include.checked = value === "problem" && Boolean(opening.withDetails);
    showDetails();
  };
  include.onchange = () => {
    touched = true;
    showDetails();
  };
  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (message.value.trim().length < FEEDBACK_LIMITS.shortestMessage) {
      said.textContent = text.tooShort;
      message.focus();
      return;
    }
    send.disabled = true;
    send.textContent = text.sending;
    said.textContent = "";
    if (include.checked) await detailsLoaded;
    const draft: FeedbackDraft = {
      topic,
      kind: report ? "problem" : (form.querySelector<HTMLInputElement>('input[name="feedback-kind"]:checked')?.value ?? null) as FeedbackDraft["kind"],
      message: message.value,
      email: email.value,
      details: !report && include.checked ? details.textContent : null,
      theme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light",
    };
    const result = await api.sendFeedback(draft).catch(() => "unreachable" as const);
    if (result === "sent") {
      if (opening.afterFailure) void api.noteFailureReport("sent");
      dialog.replaceChildren(element("h2", { id: "feedback-heading", textContent: report?.heading ?? text.heading }), element("p", { textContent: report?.sent ?? text.sent }),
        element("div", { className: "actions dialog-actions" }, button(words.done, () => dialog.close(), "primary")));
      return;
    }
    said.textContent = text[result];
    send.disabled = false;
    send.textContent = sendLabel;
  };
  const form: HTMLFormElement = element("form", { onsubmit: (event: SubmitEvent) => void submit(event) },
    element("h2", { id: "feedback-heading", textContent: report?.heading ?? text.heading }),
    element("p", { className: "hint feedback-intro", textContent: report?.intro ?? text.intro }),
    ...(report ? [] : [element("fieldset", { className: "field" }, element("legend", { textContent: text.about }),
      element("div", { className: "choice-row" }, kind("problem", text.problem), kind("idea", text.idea)))]),
    element("div", { className: "field" }, element("label", { htmlFor: "feedback-message", textContent: report?.messageLabel ?? text.messageLabel }), message),
    element("div", { className: "field" }, element("label", { htmlFor: "feedback-email", textContent: text.emailLabel }), email),
    ...(report ? [] : [element("div", { className: "field" },
      element("label", { className: "choice" }, include, text.includeDetails),
      element("p", { className: "hint", textContent: text.detailsHint }),
      details)]),
    said,
    element("div", { className: "actions dialog-actions" }, button(text.cancel, () => dialog.close()), send));
  dialog.replaceChildren(form);
  if (opening.withDetails && !report) {
    include.checked = true;
    showDetails();
  }
  dialog.showModal();
  if (opening.afterFailure) void api.noteFailureReport("opened");
  message.focus();
  message.setSelectionRange(message.value.length, message.value.length); // after what's begun, to add to it
}
