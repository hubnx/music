/**
 * Send just my numbers: the whole message, word for word, then Send or
 * Cancel, so nothing leaves unseen or unpressed. The main process sends exactly the message it showed, once
 * (electron/main.ts › sendFirstWeekNumbers). From the first week's check-in (src/check-in.ts) and Settings. Each
 * opening has a dialog of its own, gone once closed, as What's new's; one at a time.
 */
import { button, element } from "./dom.ts";
import type { MusicApi } from "./shared/app-api.ts";
import { words } from "./words.ts";

let open = false; // a quick second press opens no second dialog (review, 2026-11-14)

/** The theme each report carries, which the message names. */
export function currentTheme(): "light" | "dark" {
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** Resolves "sent" once the numbers have gone, "kept" when closed without sending (or already open). */
export function openNumbers(api: MusicApi, message: string): Promise<"sent" | "kept"> {
  if (open) return Promise.resolve("kept");
  open = true;
  const text = words.numbers;
  const said = element("p", { className: "form-message", attributes: { "aria-live": "polite" } });
  const dialog = element("dialog", { className: "numbers", attributes: { "aria-labelledby": "numbers-heading" } });
  let sending = false;
  let sent = false;
  const cancel = button(words.feedbackDialog.cancel, () => dialog.close());
  const send: HTMLButtonElement = button(text.send, async () => {
    // While it's on its way it can't be called off: a Cancel then would say nothing went, when it might (review, 2026-11-14).
    sending = true;
    send.disabled = true;
    cancel.disabled = true;
    send.textContent = text.sending;
    said.textContent = "";
    const result = await api.sendFirstWeekNumbers().catch(() => "unreachable" as const);
    sending = false;
    if (result === "sent") {
      sent = true;
      dialog.close();
      return;
    }
    said.textContent = words.feedbackDialog[result]; // kept open, to try again or cancel
    send.disabled = false;
    cancel.disabled = false;
    send.textContent = text.send;
  }, "primary");
  dialog.addEventListener("cancel", (event) => {
    if (sending) event.preventDefault(); // Escape waits too
  });
  dialog.append(
    element("h2", { id: "numbers-heading", textContent: text.open }),
    element("p", { className: "hint", textContent: text.intro }),
    element("pre", { className: "detail", textContent: message }),
    said,
    element("div", { className: "actions dialog-actions" }, cancel, send),
  );
  document.body.append(dialog);
  dialog.showModal();
  cancel.focus(); // a held Enter from the button that opened it never lands on Send
  return new Promise((resolve) => dialog.addEventListener("close", () => {
    dialog.remove();
    open = false;
    resolve(sent ? "sent" : "kept");
  }, { once: true }));
}
