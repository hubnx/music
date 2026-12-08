/**
 * The first week's check-in (electron/first-week.ts), the beta's measure: once seven days have passed, a strip under
 * the top bar, shaped as the update's, says how many songs the person made and asks how it's going. *Send just my
 * numbers* sends the counts in one press, after showing exactly what goes (src/numbers-view.ts), as a written answer
 * is rarely sent and the beta's rule needs the counts; *Tell us* opens
 * the feedback form with the details ticked. Nothing is sent unless they send it. Asked for once: the main process
 * marks it asked as it answers.
 */
import { button, element, required } from "./dom.ts";
import { openFeedback } from "./feedback-view.ts";
import { currentTheme, openNumbers } from "./numbers-view.ts";
import type { MusicApi } from "./shared/app-api.ts";
import { words } from "./words.ts";

// How long the thanks stays before the strip goes.
const THANKS_MILLISECONDS = 6000;

export async function offerCheckIn(api: MusicApi, strip: HTMLElement): Promise<void> {
  const count = await api.checkIn();
  if (!count) return;
  const close = () => {
    strip.hidden = true;
    strip.replaceChildren();
  };
  strip.replaceChildren(
    element("p", { textContent: words.checkIn.asked(count.songs) }),
    element("div", { className: "actions" },
      button(words.checkIn.notNow, close),
      button(words.checkIn.tellUs, () => {
        close();
        openFeedback(api, required<HTMLDialogElement>("#feedback"), { withDetails: true });
      }),
      button(words.numbers.open, async () => {
        const numbers = await api.firstWeekNumbers(currentTheme());
        if (!numbers || numbers.sentAt || (await openNumbers(api, numbers.message)) !== "sent") return;
        strip.replaceChildren(element("p", { textContent: words.numbers.thanks }));
        setTimeout(close, THANKS_MILLISECONDS);
      }, "primary")));
  strip.hidden = false;
}
