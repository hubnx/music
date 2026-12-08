/** The first-open screen: what setting up does, its progress step by step, or why it stopped. */
import { browserButton, button, element, playIcon, required } from "./dom.ts";
import { openFeedback } from "./feedback-view.ts";
import { elapsed, gigabytes, songLength } from "./format.ts";
import { EXAMPLE_SONGS, EXAMPLES_URL, MEMORY_GIGABYTES, type EngineStatus, type MusicApi, type WebsitePage } from "./shared/app-api.ts";
import { errorWords, words } from "./words.ts";

const marks = { mark: words.opensBrowserMark, spoken: words.opensBrowser };
// Trying again can't help a computer the engine can't run on, or an app missing its own files.
const INSTEAD_OF_TRYING_AGAIN: Record<string, { label: string; page: WebsitePage }> = {
  unsupported_computer: { label: words.setUp.whichComputers, page: "computers" },
  older_nvidia_card: { label: words.setUp.whichComputers, page: "computers" },
  app_damaged: { label: words.setUp.downloadAgain, page: "download" },
};
let startedAt: number | null = null; // install shows no fraction for the packages, so time passing instead
// Made once and kept: the card above is drawn again at every step of setup, and a song playing plays on.
let examples: HTMLElement | null = null;

export function renderSetup(screen: HTMLElement, status: Exclude<EngineStatus, { state: "ready" }>, api: MusicApi): void {
  const card = element("section", { className: "card setup", attributes: { "aria-labelledby": "setup-heading" } });
  if (status.state === "failed") {
    startedAt = null;
    const instead = INSTEAD_OF_TRYING_AGAIN[status.error];
    card.append(
      element("h1", { id: "setup-heading", textContent: words.setUp.failedHeading(status.error) }),
      element("p", { textContent: errorWords(status.error) }),
      element("div", { className: "actions" },
        instead
          ? browserButton(instead.label, () => void api.openWebsite(instead.page), marks)
          : button(words.tryAgain, () => void api.setUp(), "primary"),
        // The log is what tells us why: the form opens with it ticked and shown, the message begun.
        button(words.setUp.sendLog, () => openFeedback(api, required<HTMLDialogElement>("#feedback"),
          { kind: "problem", message: `${words.setUp.failedHeading(status.error)}. `, withDetails: true, afterFailure: true }))),
      // What a report carries, and that it needs the person's press (the failure reports' brief).
      element("p", { className: "hint", textContent: words.failureReport.contains }),
      element("details", {}, element("summary", { textContent: words.details }),
        element("pre", { className: "detail", textContent: `${status.error}: ${status.detail}` })),
    );
  } else if (status.state === "needs_setup") {
    startedAt = null;
    card.append(
      element("h1", { id: "setup-heading", textContent: words.setUp.heading }),
      element("p", { textContent: words.setUp.intro(status.downloadGigabytes) }),
      ...(status.memoryGigabytes < MEMORY_GIGABYTES.needed
        ? [element("p", { className: "notice", textContent: words.setUp.lowMemory(status.memoryGigabytes, MEMORY_GIGABYTES.needed, MEMORY_GIGABYTES.recommended) })]
        : []),
      element("div", { className: "actions" }, button(words.setUp.button, () => void api.setUp(), "primary")),
    );
  } else {
    startedAt ??= Date.now();
    // The engine names its setup's steps: fewer on a copy that carries its engine (app-api.ts › SETUP_STEPS).
    const current = status.steps.indexOf(status.step);
    const steps = element("ol", { className: "steps" });
    status.steps.forEach((step, index) => {
      const state = index < current ? "done" : index === current ? "current" : "waiting";
      const item = element("li", { className: state, attributes: state === "current" ? { "aria-current": "step" } : {} },
        element("span", { className: "step-name", textContent: words.setUp.steps[step] }));
      if (state === "current") item.append(stepProgress(status));
      steps.append(item);
    });
    card.append(
      element("h1", { id: "setup-heading", textContent: words.setUp.heading }),
      steps,
      element("p", { className: "hint", textContent: words.setUp.reassurance }),
    );
  }
  examples ??= exampleSongs();
  const shown = screen.querySelector(":scope > .card.setup");
  if (shown && examples.parentElement === screen) shown.replaceWith(card);
  else screen.replaceChildren(card, examples);
}

/** Songs it made, to hear while it sets up, or on a computer that can't make them (docs/features/first-run.md):
 * played from the website, and only when pressed, one at a time through one player. */
function exampleSongs(): HTMLElement {
  const audio = element("audio", { preload: "none" });
  const message = element("p", { className: "hint", attributes: { "aria-live": "polite" } });
  const rows = EXAMPLE_SONGS.map((song) => {
    const address = `${EXAMPLES_URL}${song.file}`;
    const play = element("button", { type: "button", className: "player-play" });
    const time = element("span", { className: "player-time" });
    play.onclick = () => {
      message.textContent = "";
      if (audio.src === address && !audio.paused) return void audio.pause();
      if (audio.src !== address) audio.src = address;
      audio.play().catch((error: unknown) => {
        console.error("example_play_failed", song.file, error); // offline, most likely: the window says so
        message.textContent = words.setUp.exampleFailed;
      });
    };
    const row = element("li", { className: "example-song" }, play,
      element("span", { className: "example-name" }, element("strong", { textContent: song.title }), element("span", { className: "hint", textContent: song.style })),
      time);
    return { song, address, play, time, row };
  });
  const show = () => {
    for (const { song, address, play, time } of rows) {
      const playing = audio.src === address && !audio.paused;
      play.replaceChildren(playIcon(playing ? "pause" : "play"));
      play.setAttribute("aria-label", (playing ? words.setUp.pauseExample : words.setUp.playExample)(song.title));
      time.textContent = audio.src === address && audio.currentTime > 0 ? songLength(audio.currentTime) : "";
    }
  };
  for (const change of ["play", "pause", "ended", "timeupdate"]) audio.addEventListener(change, show);
  show();
  return element("section", { className: "card setup-examples", attributes: { "aria-labelledby": "examples-heading" } },
    element("h2", { id: "examples-heading", textContent: words.setUp.examplesHeading }),
    element("p", { className: "hint", textContent: words.setUp.examplesIntro }),
    element("ul", { className: "example-songs" }, ...rows.map(({ row }) => row)),
    message,
    audio);
}

function stepProgress(status: Extract<EngineStatus, { state: "setting_up" }>): HTMLElement {
  const holder = element("div", { className: "step-progress", attributes: { "aria-live": "polite" } });
  const bar = element("progress", { max: 1 });
  if (status.fraction !== null) bar.value = status.fraction;
  holder.append(bar);
  if (status.bytes !== null && status.totalBytes) {
    holder.append(element("span", { className: "hint", textContent: words.setUp.downloaded(gigabytes(status.bytes), gigabytes(status.totalBytes)) }));
  } else if (status.step === "packages" && startedAt !== null) {
    holder.append(element("span", { className: "hint", textContent: words.setUp.secondsSoFar(elapsed(Math.round((Date.now() - startedAt) / 1000))) }));
  }
  return holder;
}
