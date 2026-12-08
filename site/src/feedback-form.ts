/**
 * The feedback page's form, sent from the page to Hub Nexus's feedback route as the app's reports
 * are (decided 2026-11-04), in the app's own words and with its report builder
 * (app/src/words.ts › feedbackDialog, app-api.ts › feedbackRequest). Without cookies: the route's
 * CORS answers music.hubnx.com only so. ?dryRun=1 on the page asks the route for a dry run, which
 * checks everything and keeps nothing: how the release's live check tries the live page.
 */
import { FEEDBACK_LIMITS, FEEDBACK_URL, feedbackRequest } from "../../app/src/shared/app-api.ts";
import { words } from "../../app/src/words.ts";

/** The form's markup, written into feedback/index.html at build time (vite.config.ts). */
export function renderFeedbackForm(): string {
  const text = words.feedbackDialog;
  return `<form id="feedback-form" class="feedback-form" novalidate>
          <fieldset class="field">
            <legend>${text.about}</legend>
            <label class="choice"><input type="radio" name="kind" value="problem" /> ${text.problem}</label>
            <label class="choice"><input type="radio" name="kind" value="idea" /> ${text.idea}</label>
          </fieldset>
          <div class="field">
            <label for="feedback-message">${text.messageLabel}</label>
            <textarea id="feedback-message" name="message" rows="6" maxlength="${FEEDBACK_LIMITS.longestMessage}"></textarea>
          </div>
          <div class="field">
            <label for="feedback-email">${text.emailLabel}</label>
            <input id="feedback-email" name="email" type="email" maxlength="${FEEDBACK_LIMITS.longestEmail}" autocomplete="email" />
          </div>
          <p class="form-message" aria-live="polite"></p>
          <button type="submit" class="button">${text.send}</button>
        </form>`;
}

export function wireFeedbackForm(form: HTMLFormElement): void {
  const text = words.feedbackDialog;
  const said = form.querySelector<HTMLElement>(".form-message")!;
  const send = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const message = form.querySelector<HTMLTextAreaElement>("textarea")!;
  const address = new URLSearchParams(location.search).has("dryRun") ? `${FEEDBACK_URL}?dryRun=1` : FEEDBACK_URL;
  const submit = async () => {
    if (message.value.trim().length < FEEDBACK_LIMITS.shortestMessage) {
      said.textContent = text.tooShort;
      message.focus();
      return;
    }
    send.disabled = true;
    send.textContent = text.sending;
    said.textContent = "";
    const data = new FormData(form);
    const kind = data.get("kind");
    const body = feedbackRequest({
      kind: kind === "problem" || kind === "idea" ? kind : null,
      message: message.value,
      email: String(data.get("email") ?? ""),
      context: { locale: navigator.language, theme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light" },
      url: location.origin + location.pathname,
    });
    try {
      const response = await fetch(address, { method: "POST", credentials: "omit", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (response.ok) {
        const thanks = document.createElement("p");
        thanks.className = "lead";
        thanks.setAttribute("role", "status");
        thanks.textContent = text.sent;
        form.replaceWith(thanks);
        return;
      }
      console.error("feedback_refused", response.status);
      said.textContent = response.status === 429 ? text.too_many : text.refused;
    } catch (error) {
      console.error("feedback_unreachable", error);
      said.textContent = text.unreachable;
    }
    send.disabled = false;
    send.textContent = text.send;
  };
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void submit();
  });
}
