/** The Settings dialog: where songs go, the downloaded parts, feedback, and about the app, with its updates. */
import { button, element, required } from "./dom.ts";
import { openFeedback } from "./feedback-view.ts";
import { currentTheme, openNumbers } from "./numbers-view.ts";
import { diskSize } from "./format.ts";
import type { PhoneView } from "./phone-view.ts";
import type { MusicApi } from "./shared/app-api.ts";
import type { UpdateView } from "./update-view.ts";
import { words } from "./words.ts";
import { openLicenses } from "./licenses-view.ts";

export async function openSettings(api: MusicApi, dialog: HTMLDialogElement, updates: UpdateView, phone: PhoneView): Promise<void> {
  const text = words.settingsDialog;
  const folder = element("p", { className: "path", textContent: await api.songsFolder() });
  const version = await api.appVersion();
  const updateLine = await updates.aboutLine();
  const numbers = await api.firstWeekNumbers(currentTheme());
  // Sent once: then the date it went, in place of the button (review, 2026-11-14: it could be sent again and again).
  const numbersPlace = element("span");
  const showSent = (when: string) => numbersPlace.replaceChildren(element("span", { className: "hint", textContent: words.numbers.sentOn(new Date(when)) }));
  if (numbers?.sentAt) showSent(numbers.sentAt);
  else if (numbers) {
    numbersPlace.replaceChildren(button(words.numbers.open, async () => {
      if ((await openNumbers(api, numbers.message)) === "sent") showSent(new Date().toISOString());
    }));
  }
  const marks = { mark: words.opensBrowserMark, spoken: words.opensBrowser };
  const size = element("p", { textContent: text.measuring });
  const removing = element("div", { className: "actions" });
  const link = (label: string, page: Parameters<MusicApi["openWebsite"]>[0]) =>
    element("a", { href: "#", textContent: `${label} ${marks.mark}`, attributes: { "aria-label": `${label} ${marks.spoken}` },
      onclick: (event: MouseEvent) => {
        event.preventDefault();
        void api.openWebsite(page);
      } });
  dialog.replaceChildren(
    element("h2", { id: "settings-heading", textContent: text.heading }),
    section(text.songsFolder, folder, button(text.change, async () => {
      try {
        const chosen = await api.chooseSongsFolder();
        if (chosen) folder.textContent = chosen;
      } catch (error) {
        console.error("songs_folder_change_failed", error);
        folder.textContent = String(error).includes("songs_folder_busy") ? text.changeWhileBusy : text.changeFailed;
      }
    })),
    // The whole library to a phone (one song's opens from its own button, beside Save as video).
    section(words.phone.heading, element("p", { textContent: words.phone.settingsText }),
      element("div", { className: "actions" }, button(words.phone.send, () => {
        dialog.close();
        void phone.open(null);
      }))),
    section(text.downloads, size, removing),
    section(text.feedback, element("p", { textContent: text.feedbackText }),
      element("div", { className: "actions" },
        button(words.sendFeedback, () => {
          dialog.close();
          openFeedback(api, required<HTMLDialogElement>("#feedback"));
        }),
        // The check-in's one-press counts, for anyone, at any time, with no prompt; once there's a first week to count.
        numbersPlace)),
    section(text.about,
      element("p", { className: "about-name" }, element("strong", { textContent: words.appName }), ` ${version}`),
      updateLine,
      // Open source, linked wherever the app speaks of itself (decided 2026-12-14); no star count until 100.
      element("p", {}, link(text.aboutHubNexus, "hubNexus")),
      element("p", {}, link(text.sourceCode, "github")),
      element("p", {}, `${text.rightsShort} `, link(text.rightsMore, "yourSongs")),
      element("p", { className: "about-links" }, link(text.privacy, "privacy"), link(text.terms, "terms"),
        // In the app, offline: the licenses travel with the copy (licenses-view.ts).
        element("a", { href: "#", textContent: text.licenses, onclick: (event: MouseEvent) => {
          event.preventDefault();
          void openLicenses(api);
        } })),
      element("p", { className: "hint", textContent: text.copyright(new Date().getFullYear()) })),
    element("div", { className: "actions dialog-actions" }, button(words.done, () => dialog.close(), "primary")),
  );
  dialog.showModal();
  // Measured after the dialog shows: walking the parts' many files takes a moment.
  try {
    const bytes = await api.downloadsBytes();
    size.textContent = bytes > 0 ? text.downloadsSize(diskSize(bytes)) : text.nothingDownloaded;
    if (bytes > 0) removeControls(api, dialog, removing);
  } catch (error) {
    console.error("downloads_size_failed", error);
    size.hidden = true;
    removeControls(api, dialog, removing);
  }
}

function section(heading: string, ...content: HTMLElement[]): HTMLElement {
  return element("section", { className: "setting" }, element("h3", { textContent: heading }), ...content);
}

/** Asks in place before removing: the parts take a long download to get back. */
function removeControls(api: MusicApi, dialog: HTMLDialogElement, holder: HTMLElement): void {
  const text = words.settingsDialog;
  const ask = () => holder.replaceChildren(
    element("p", { className: "confirm", textContent: text.removeQuestion }),
    button(text.removeConfirm, async () => {
      try {
        await api.removeDownloads();
        dialog.close();
      } catch (error) {
        console.error("remove_downloads_failed", error);
        holder.replaceChildren(element("p", { className: "confirm", textContent: text.removeFailed }), button(text.remove, ask));
      }
    }, "danger"),
    button(text.keep, () => holder.replaceChildren(button(text.remove, ask)), "quiet"));
  holder.replaceChildren(button(text.remove, ask));
}
