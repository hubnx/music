/**
 * Send to your phone in the window (the server: electron/phone-sharing.ts; its security
 * design: electron/phone-server.ts):
 * - the dialog: what happens and what the computer will ask, the network when there's more than one, then the code
 *   with its address in words; once a phone is in, that it's in, Connect another phone, and Stop;
 * - the notice above the studio while sharing, with Stop, and why it stopped when it stopped by itself;
 * - the files a phone asks for, made here as Save as MP3 and Save as video make them.
 */
import { button, element } from "./dom.ts";
import { songVideo } from "./lyric-video-view.ts";
import { qrCode } from "./qr-code.ts";
import type { MusicApi, PhoneFileAsked, PhoneNetwork, PhoneState } from "./shared/app-api.ts";
import { songFile } from "./song-export.ts";
import { words } from "./words.ts";

export class PhoneView {
  private state: PhoneState = { state: "off", ended: null };
  private songId: string | null = null; // the song the dialog was opened from, for the next code
  private codeFor: string | null = null; // the song the code showing opens on
  private vpn = false;
  private readonly making = new Set<AbortController>();

  constructor(private readonly api: MusicApi, private readonly dialog: HTMLDialogElement, private readonly notice: HTMLElement) {
    api.onPhone((state) => this.changed(state));
    api.onPhoneFileAsked((asked, progress) => this.make(asked, progress));
    void api.phoneState().then((state) => this.changed(state));
  }

  /** From a song (its phone opens on it) or from Settings (the list). */
  async open(songId: string | null): Promise<void> {
    this.songId = songId;
    if (this.state.state === "open") {
      // Already sharing: the code showing stays, unless it opens on another song (a new code replaces it).
      if (this.state.url && songId && songId !== this.codeFor) {
        this.state = await this.api.phoneAnotherPhone(songId);
        this.codeFor = songId;
      }
      this.render();
    } else {
      await this.renderStart();
    }
    if (!this.dialog.open) this.dialog.showModal();
  }

  private changed(state: PhoneState): void {
    const was = this.state;
    this.state = state;
    if (state.state === "off") for (const controller of this.making) controller.abort();
    this.showNotice();
    // Stopped by the person: the dialog goes with it. Stopped by itself: it says why, where they're looking.
    if (this.dialog.open && state.state === "off" && state.ended === "stopped") this.dialog.close();
    else if (this.dialog.open && (state.state === "open" || was.state === "open")) this.render();
  }

  /** Before the code: what happens, what the computer will ask, which network. */
  private async renderStart(): Promise<void> {
    const text = words.phone;
    const found = await this.api.phoneNetworks();
    this.vpn = found.vpn;
    const heading = element("h2", { id: "phone-heading", textContent: text.heading });
    if (!found.networks.length) {
      this.dialog.replaceChildren(heading, element("p", { textContent: text.noNetwork }),
        element("div", { className: "actions dialog-actions" }, button(text.close, () => this.dialog.close()), button(words.tryAgain, () => void this.renderStart(), "primary")));
      return;
    }
    const choice = (network: PhoneNetwork, index: number) => element("label", { className: "choice" },
      element("input", { type: "radio", name: "phone-network", value: network.address, checked: index === 0 }), text.network(network.name, network.address));
    const said = element("p", { className: "form-message", attributes: { "aria-live": "polite" } });
    const show = element("button", { type: "submit", className: "primary", textContent: text.show });
    const form: HTMLFormElement = element("form", { onsubmit: (event: SubmitEvent) => {
      event.preventDefault();
      const address = form.querySelector<HTMLInputElement>('input[name="phone-network"]:checked')?.value ?? found.networks[0]!.address;
      show.disabled = true; // one press, one server
      void this.api.phoneStart(address, this.songId).then((state) => {
        this.state = state;
        this.codeFor = this.songId;
        if (state.state === "off") said.textContent = text.ended.failed;
        else this.render();
        this.showNotice();
      }, (error: unknown) => {
        console.error("phone_start_failed", error);
        said.textContent = text.ended.failed;
      }).finally(() => {
        show.disabled = false;
      });
    } },
      heading,
      element("p", { textContent: text.intro }),
      ...(text.firewall ? [element("p", { className: "notice", textContent: text.firewall })] : []),
      element("p", { className: "hint phone-caution", textContent: text.ownWifi }),
      ...(found.networks.length > 1 ? [element("fieldset", { className: "field" }, element("legend", { textContent: text.networkLegend }), ...found.networks.map(choice))] : []),
      said,
      element("div", { className: "actions dialog-actions" }, button(words.cancel, () => this.dialog.close()), show));
    this.dialog.replaceChildren(form);
  }

  /** While sharing: the code and its address, or the phone that's in; once it stopped by itself, why. */
  private render(): void {
    const text = words.phone;
    const heading = element("h2", { id: "phone-heading", textContent: text.heading });
    const close = button(text.close, () => this.dialog.close());
    const stop = button(text.stop, () => void this.api.phoneStop());
    const state = this.state;
    if (state.state === "off") {
      this.dialog.replaceChildren(heading, element("p", { textContent: state.ended ? text.ended[state.ended] : text.ended.stopped }),
        element("div", { className: "actions dialog-actions" }, close, button(text.again, () => void this.renderStart(), "primary")));
      return;
    }
    if (state.url) {
      this.dialog.replaceChildren(heading,
        element("p", { textContent: text.scan }),
        element("div", { className: "phone-code" }, qrCode(state.url, text.codeLabel)),
        element("p", { className: "hint", textContent: text.typeIt }),
        element("p", { className: "phone-address", textContent: state.url }),
        element("p", { className: "hint", textContent: text.closes }),
        ...(state.waitedLong ? [element("p", { className: "notice", attributes: { role: "status" }, textContent: this.vpn ? `${text.noPhoneYet} ${text.vpn}` : text.noPhoneYet })] : []),
        element("div", { className: "actions dialog-actions" }, stop, close));
      return;
    }
    this.dialog.replaceChildren(heading,
      element("p", { className: "phone-connected", textContent: text.connected(state.phones) }),
      element("p", { className: "hint", textContent: text.connectedHint }),
      element("div", { className: "actions dialog-actions" }, button(text.anotherPhone, () => void this.api.phoneAnotherPhone(this.songId).then((next) => {
        this.state = next;
        this.codeFor = this.songId;
        this.render();
      })), stop, close));
  }

  /** Above the studio while sharing, so it's never left open unseen; and why it stopped, when it stopped by itself. */
  private showNotice(): void {
    const text = words.phone;
    const state = this.state;
    if (state.state === "off") {
      const ended = state.ended && state.ended !== "stopped" ? text.ended[state.ended] : null;
      this.notice.hidden = !ended || this.dialog.open;
      if (ended) this.notice.replaceChildren(element("p", { textContent: ended }), button(words.done, () => { this.notice.hidden = true; }));
      return;
    }
    this.notice.hidden = false;
    this.notice.replaceChildren(element("p", { textContent: state.url && state.phones === 0 ? text.waitingNotice : text.sharingNotice(state.phones) }),
      element("div", { className: "actions" },
        ...(state.url ? [button(text.showCode, () => void this.open(this.songId))] : []),
        button(text.stop, () => void this.api.phoneStop())));
  }

  /** What a phone asked for, made as Save as MP3 and Save as video make it; stopped if sharing stops. */
  private async make(asked: PhoneFileAsked, progress: (fraction: number) => void): Promise<Uint8Array> {
    const song = (await this.api.songs()).find((one) => one.id === asked.songId);
    if (!song) throw new Error("phone_song_gone");
    const controller = new AbortController();
    this.making.add(controller);
    try {
      if (asked.kind === "mp3") return await songFile(song, "mp3");
      const choice = { size: "phone", tag: true } as const; // Save as video's defaults (its brief)
      const bytes = await songVideo(song, choice, progress, controller.signal);
      void this.api.noteLyricVideo(choice);
      return bytes;
    } catch (error) {
      if (!controller.signal.aborted) console.error("phone_file_failed", asked.kind, error);
      throw error;
    } finally {
      this.making.delete(controller);
    }
  }
}
