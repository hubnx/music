/**
 * A newer version, as the window shows it (electron/updates.ts): the notice under the top bar once it's ready, or out
 * of this copy's reach; Settings › About's line, with a check the person can ask for (and the Mac menu's *Check for
 * Updates…*); and, from either, What's new before it installs (src/whats-new-view.ts). Restart to update quits the
 * app, so each of its buttons hides while setup or a song is under way.
 */
import { browserButton, button, element } from "./dom.ts";
import type { MusicApi, Update, UpdateCheck, UpdateSource } from "./shared/app-api.ts";
import { okButton, openWhatsNew } from "./whats-new-view.ts";
import { words } from "./words.ts";

/** Settings › About's line while Settings is open, and what the person's check found, if they asked. */
interface AboutLine {
  row: HTMLElement;
  source: UpdateSource;
  checked: UpdateCheck | { found: "checking" } | null;
}

export class UpdateView {
  private update: Update | null = null;
  private busy = false;
  private about: AboutLine | null = null;

  constructor(private readonly api: MusicApi, private readonly notice: HTMLElement) {
    api.onUpdate((update) => this.show(update));
  }

  /** What the main process found before the window opened. */
  async start(): Promise<void> {
    this.show(await this.api.update());
  }

  /** Setup or a song under way: Restart to update would cut it short, so it hides until they're done. */
  setBusy(busy: boolean): void {
    this.busy = busy;
    for (const restart of restartButtons()) restart.hidden = busy;
  }

  /** Settings › About's line: the version found, else a check for one, or who updates this copy. */
  async aboutLine(): Promise<HTMLElement> {
    // Focusable, so focus has somewhere to go when the button pressed in it is replaced by what it found.
    const row = element("div", { className: "update-row", tabIndex: -1, attributes: { "aria-live": "polite" } });
    this.about = { row, source: await this.api.updateSource(), checked: null };
    this.renderAbout();
    return row;
  }

  /** The person's check, from About or the Mac menu (src/main.ts opens Settings first): one at a time. */
  async check(): Promise<void> {
    const about = this.about;
    if (!about || about.checked?.found === "checking" || this.update) return;
    about.checked = { found: "checking" };
    this.renderAbout();
    about.checked = await this.api.checkForUpdates().catch((error: unknown): UpdateCheck => {
      console.error("update_check_failed", error);
      return { found: "unreachable" };
    });
    // Its news may come after the answer.
    if (about.checked.found === "update" && !this.update) this.show(about.checked.update);
    else this.renderAbout();
  }

  private show(update: Update | null): void {
    this.update = update;
    // The notice: a version ready, or out of reach. One still downloading shows in About alone, as it's soon ready.
    if (update && update.state !== "downloading") {
      this.notice.replaceChildren(element("p", { textContent: sentence(update) }), element("div", { className: "actions" }, ...this.buttons(update)));
      this.notice.hidden = false;
    } else {
      this.notice.hidden = true;
      this.notice.replaceChildren();
    }
    this.renderAbout();
  }

  private renderAbout(): void {
    if (!this.about) return;
    const { row, source, checked } = this.about;
    const focused = row.contains(document.activeElement);
    row.replaceChildren(...this.aboutContent(source, checked));
    if (focused) (row.querySelector("button") ?? row).focus();
  }

  private aboutContent(source: UpdateSource, checked: AboutLine["checked"]): HTMLElement[] {
    const line = (text: string, ...buttons: HTMLButtonElement[]) =>
      [element("p", { textContent: text }), ...(buttons.length ? [element("div", { className: "actions" }, ...buttons)] : [])];
    const check = () => void this.check();
    if (this.update) return line(sentence(this.update), ...this.buttons(this.update));
    if (source === "microsoft_store") return line(words.update.microsoftStore, button(words.update.openMicrosoftStore, () => void this.api.openWebsite("microsoftStore")));
    if (source === "mac_app_store") return line(words.update.macAppStore);
    switch (checked?.found) {
      case "checking": return line(words.update.checking);
      case "newest": return line(words.update.newest);
      case "unreachable": return line(words.update.unreachable, button(words.update.tryAgain, check));
      case "not_updating": return line(words.update.notUpdating);
      default: return [element("div", { className: "actions" }, button(words.update.check, check))];
    }
  }

  /** What's new, if its feed said, then what the person can do: restart into it, or download it. */
  private buttons(update: Update): HTMLButtonElement[] {
    const action = this.action(update);
    action?.classList.add("primary");
    const whatsNew = button(words.update.whatsNew, () => {
      const inDialog = this.action(update);
      void openWhatsNew(update.notes, inDialog ? [button(words.update.later, () => undefined), inDialog] : [okButton()]);
    });
    return [...(update.notes.length ? [whatsNew] : []), ...(action ? [action] : [])];
  }

  /** Restart into it once it's ready; download it when it's out of this copy's reach; nothing while it downloads. */
  private action(update: Update): HTMLButtonElement | null {
    if (update.state === "out_of_reach") {
      return browserButton(words.update.download, () => void this.api.openWebsite("download"), { mark: words.opensBrowserMark, spoken: words.opensBrowser });
    }
    if (update.state !== "ready") return null;
    // Waits out a song's lyric timing first (SongEngine.idleSoon), so every such button says it's on its way.
    const restart = button(words.update.restart, async () => {
      const marked = (restarting: boolean) => {
        for (const each of restartButtons()) {
          each.disabled = restarting;
          each.textContent = restarting ? words.update.restarting : words.update.restart;
        }
      };
      marked(true);
      if (!(await this.api.installUpdate())) marked(false);
    });
    restart.dataset.restart = "";
    restart.hidden = this.busy;
    return restart;
  }
}

function restartButtons(): NodeListOf<HTMLButtonElement> {
  return document.querySelectorAll<HTMLButtonElement>("button[data-restart]");
}

function sentence(update: Update): string {
  if (update.state === "ready") return words.update.ready(update.version);
  if (update.state === "out_of_reach") return words.update.outOfReach(update.version);
  return words.update.downloading(update.version);
}
