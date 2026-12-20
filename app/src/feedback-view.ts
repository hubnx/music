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

let latestOpening = 0;

export async function openFeedback(api: MusicApi, dialog: HTMLDialogElement, opening: FeedbackOpening = {}): Promise<void> {
  if (dialog.open) return;
  const turn = ++latestOpening;
  const topic = opening.topic ?? "feedback";
  const text = words.feedbackDialog;
  const report = topic === "song_report" ? words.reportDialog : null;
  const attach = element("input", { id: "feedback-picture", type: "checkbox", checked: false, disabled: true,
    attributes: { "aria-describedby": "picture-warning" } });
  const image = element("img", { alt: text.pictureAlt, draggable: false });
  const zoom: HTMLButtonElement = element("button", { type: "button", className: "picture-preview", ariaPressed: "false",
    onclick: () => { zoom.ariaPressed = String(zoom.ariaPressed !== "true"); } }, image);
  const picture = element("div", { className: "field" }, zoom,
    element("label", { className: "choice" }, attach, text.includePicture),
    element("p", { id: "picture-warning", className: "hint", textContent: text.pictureWarning }));
  let pictureId: string | undefined;
  const release = () => {
    if (pictureId) void api.releaseFeedbackPicture(pictureId);
    pictureId = undefined;
    image.removeAttribute("src");
    picture.remove();
  };
  if (topic === "feedback" && !opening.afterFailure) {
    // Let the window paint without Settings or the check-in. Hidden windows may get no frames.
    await new Promise<void>((resolve) => {
      const timeout = setTimeout(resolve, 100);
      requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(timeout); resolve(); }));
    });
    if (turn !== latestOpening) return;
    const preview = await api.captureFeedbackPicture().catch(() => null);
    pictureId = preview?.id;
    if (turn !== latestOpening) return release();
    if (preview) {
      image.onload = () => { attach.disabled = send.disabled; };
      image.onerror = release;
      image.src = preview.url;
    }
  }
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
    const consent = !attach.disabled && attach.checked;
    if (include.checked) await detailsLoaded;
    if (!dialog.open || turn !== latestOpening) return;
    const draft: FeedbackDraft = {
      topic,
      ...(consent && attach.checked && pictureId ? { pictureId } : {}),
      kind: report ? "problem" : (form.querySelector<HTMLInputElement>('input[name="feedback-kind"]:checked')?.value ?? null) as FeedbackDraft["kind"],
      message: message.value,
      email: email.value,
      details: !report && include.checked ? details.textContent : null,
      theme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light",
    };
    if (pictureId) attach.disabled = true; // once sent, unchecking cannot recall the picture
    const result = await api.sendFeedback(draft).catch(() => "unreachable" as const);
    if (result === "sent" && opening.afterFailure) void api.noteFailureReport("sent");
    if (!dialog.open || turn !== latestOpening) return;
    if (result === "sent") {
      release();
      dialog.replaceChildren(element("h2", { id: "feedback-heading", textContent: report?.heading ?? text.heading }), element("p", { textContent: report?.sent ?? text.sent }),
        element("div", { className: "actions dialog-actions" }, button(words.done, () => dialog.close(), "primary")));
      return;
    }
    attach.disabled = !image.naturalWidth;
    said.textContent = text[result];
    send.disabled = false;
    send.textContent = sendLabel;
  };
  const form: HTMLFormElement = element("form", { onsubmit: submit },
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
    pictureId && picture,
    said,
    element("div", { className: "actions dialog-actions" }, button(text.cancel, () => dialog.close()), send));
  dialog.replaceChildren(form);
  if (opening.withDetails && !report) {
    include.checked = true;
    showDetails();
  }
  dialog.showModal();
  // A queued close event could arrive after the same dialog has reopened.
  dialog.addEventListener("beforetoggle", () => { release(); dialog.replaceChildren(); }, { once: true });
  if (opening.afterFailure) void api.noteFailureReport("opened");
  message.focus();
  message.setSelectionRange(message.value.length, message.value.length); // after what's begun, to add to it
}
