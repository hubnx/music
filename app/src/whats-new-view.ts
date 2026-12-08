/**
 * What's new (src/shared/release-notes.ts): what each version changes, newest first, each under its number when
 * there are several. Shown before a found version installs, with its install or download button
 * (src/update-view.ts), and once on a new version's first open, with OK (src/main.ts). Short, shown once and closed
 * in one click: VS Code's long notes after every update drew searches for how to stop them.
 */
import { button, element } from "./dom.ts";
import type { ReleaseNote } from "./shared/release-notes.ts";
import { words } from "./words.ts";

/** Opens a dialog with these notes and buttons, the last of them the main one; each button closes it as it acts.
 * Each opening has a dialog of its own, gone once closed, so one opened from Settings over the first open's never
 * replaces it (review, 2026-11-13). Resolves once it's closed, by a button or Escape. */
export function openWhatsNew(notes: ReleaseNote[], buttons: HTMLButtonElement[]): Promise<void> {
  const newest = notes[0];
  if (!newest) return Promise.resolve();
  const list = (note: ReleaseNote) => element("ul", { className: "whats-new-lines" }, ...note.lines.map((line) => element("li", { textContent: line })));
  return openNote(notes.length === 1 ? words.whatsNew.heading(newest.version) : words.whatsNew.headingSeveral,
    notes.length === 1 ? [list(newest)]
      : notes.map((note) => element("section", { className: "whats-new-version" }, element("h3", { textContent: note.version }), list(note))),
    buttons);
}

/** The rename's note, once, on the first open of a copy that knew the app as Songbrew (src/main.ts): the songs
 * folder's line only where the folder in use is the one that moved (electron/paths.ts), so it's true for a person
 * who picked their own folder too. */
export function openRenameNote(songsFolderMoved: boolean): Promise<void> {
  return openNote(words.renamed.heading,
    [element("p", { textContent: words.renamed.body }), ...(songsFolderMoved ? [element("p", { textContent: words.renamed.songsMoved })] : [])],
    [okButton()]);
}

/** The launch's note, once, on the first open of OPEN_SOURCE_VERSION after an earlier version (src/main.ts). */
export function openOpenSourceNote(openGitHub: () => void): Promise<void> {
  return openNote(words.openSource.heading, [element("p", { textContent: words.openSource.body })],
    [button(words.openSource.close, () => undefined), button(words.openSource.openGitHub, openGitHub)]);
}

function openNote(headingText: string, body: HTMLElement[], buttons: HTMLButtonElement[]): Promise<void> {
  const heading = `whats-new-heading-${++opened}`;
  const dialog = element("dialog", { className: "whats-new", attributes: { "aria-labelledby": heading } });
  for (const pressed of buttons) pressed.addEventListener("click", () => dialog.close());
  buttons.at(-1)?.classList.add("primary");
  dialog.replaceChildren(
    element("h2", { id: heading, textContent: headingText }),
    element("div", { className: "whats-new-body" }, ...body),
    element("div", { className: "actions dialog-actions" }, ...buttons),
  );
  document.body.append(dialog);
  dialog.showModal();
  buttons.at(-1)?.focus();
  return new Promise((resolve) => dialog.addEventListener("close", () => {
    dialog.remove();
    resolve();
  }, { once: true }));
}

let opened = 0; // each dialog's heading its own id

/** The first open's buttons: OK alone. */
export function okButton(): HTMLButtonElement {
  return button(words.whatsNew.ok, () => undefined);
}
