/**
 * The main screen: make a song, follow it being made, play and keep it, and the list of songs. Three
 * regions that scroll on their own (styles.css › .studio), and the player bar at the window's foot
 * (player-bar.ts), which this hands each take's player.
 */
import { BestTakeView } from "./best-take-view.ts";
import { button, element, redrawKeepingFocus, required } from "./dom.ts";
import { openFeedback } from "./feedback-view.ts";
import { openLyricVideo } from "./lyric-video-view.ts";
import { keepDraft, readDraft } from "./draft.ts";
import { shortDate, songLength } from "./format.ts";
import { lrcFile, srtFile, type LyricFormat } from "./lyric-files.ts";
import { cuesOf, heardSkipped, lineAt, shortPartName, songParts, timeLyrics, whenSung, type LyricRow, type SongPart } from "./lyric-lines.ts";
import { LineFixView } from "./line-fix-view.ts";
import type { PhoneView } from "./phone-view.ts";
import { fixableLine } from "./shared/sung-elsewhere.ts";
import type { PlayerBar } from "./player-bar.ts";
import { anotherTakeOf, APP_NAME, RECOGNISER_KEPT_FROM_GB, songUrl, type LyricLine, type MusicApi, type Song, type SongProgress, type SongRequest, type TakeSource } from "./shared/app-api.ts";
import { LONGEST_STYLE_CHARACTERS, RESTYLE_STRENGTHS, type Computer, type HeardLine, type LineTime, type RedoMode, type RestyleStrength, type SongText } from "./shared/engine-protocol.ts";
import { songFile, type ExportFormat } from "./song-export.ts";
import { groupOf, groupTakes, takeKey, type SongGroup } from "./takes.ts";
import { errorWords, words } from "./words.ts";

type LyricsChoice = "write" | "mine" | "none";
const LENGTH_CHOICES = [60, 120, 180, 240]; // about: a song with words is made long enough for them
// No singing is made exactly as long as asked and ends on its own (check_making.py, 2026-11-12): the lengths
// a video asks for, within the engine's 30–240 seconds.
const EXACT_LENGTH_CHOICES = [30, 45, 60, 90, 120, 180, 240];
type Occasion = (typeof words.make.occasions)[number];
const NAME_LENGTH = 60; // an occasion's line around it stays inside what the engine takes (protocol.py › LONGEST_NAME_LINE_CHARACTERS)
const TIMINGS_KEPT = 5;

export class Studio {
  private songs: Song[] = []; // every take, as the library lists them
  private groups: SongGroup[] = []; // the same, grouped under their songs, as the list shows them
  private selectedId: string | null = null;
  // showDraft: the lyrics fill the song panel while the music is made, until the person picks a song.
  // part: the name of a part being made again (redo), shown in the progress; playFrom: where its take starts playing.
  // extras: a whole take (a new song, or another take), after which the best take first makes extra ones.
  // timed: its music's time is remembered for "about N seconds left"; not for a take claimed part-way (adopt).
  private making: { songId: string; musicStartedAt: number | null; showDraft: boolean; part: string | null; playFrom: number; extras: boolean; timed: boolean } | null = null;
  private readonly bestTake: BestTakeView;
  private readonly lineFix: LineFixView;
  private songsUnreadable = false;
  private starting = false; // a song or redo asked for, its id not back yet: one at a time, even on a double click
  private ready = false; // the models loaded (setReady)
  private computer: Computer | null = null; // the engine's, once ready: whether its hearing loads afresh (Fix this line's wait)
  private version = ""; // the app's, for "how it was made"
  private songMessage: HTMLElement | null = null;
  // The take in the song panel; its player's listeners, and its lyrics' (swapped when their times come), each end with them.
  // The song on show; its lyrics and its save buttons are drawn again when its timing and hearing come (onTimed).
  // takes: the takes row and the best take first's line, drawn again in place when a take made in the background joins.
  private shown: { song: Song; audio: HTMLAudioElement; listening: AbortController; lyrics: HTMLElement; lyricsListening: AbortController; saves: HTMLElement; takes: HTMLElement } | null = null;
  // How long this session's songs took to make their music, for "about N seconds left".
  private readonly musicSeconds: number[] = [];
  // Lines that came after their songs (song_lines), kept for a list read before they were filed.
  private readonly timedLines = new Map<string, LyricLine[] | null>();

  private readonly notices = element("div", { className: "notices", attributes: { role: "status" } });
  // Kept on the page from the start, as a live region must be for its changes to be read (best-take-view.ts › announce).
  private readonly announcer = element("p", { className: "visually-hidden", attributes: { role: "status", "aria-live": "polite" } });
  private announcing: { sentences: string[]; timer: ReturnType<typeof setTimeout> | null } = { sentences: [], timer: null };
  private readonly idea = element("textarea", { id: "idea", rows: 3, placeholder: words.make.ideaPlaceholder, maxLength: 2000 });
  private readonly myLyrics = element("textarea", { id: "my-lyrics", rows: 8, maxLength: 5000 });
  private readonly name = element("input", { id: "name", type: "text", maxLength: NAME_LENGTH, autocomplete: "off", spellcheck: false });
  // Asked once an occasion is picked, and only while the lyrics are written for the person: their own lyrics
  // already say the name, and a song with no singing has none to sing.
  private readonly nameHint = element("p", { className: "hint", id: "name-hint", attributes: { "aria-live": "polite" } });
  private readonly nameField = element("div", { className: "field", hidden: true },
    element("label", { htmlFor: "name", textContent: words.make.nameLabel }),
    this.name,
    this.nameHint);
  private occasion: Occasion | null = null; // the occasion picked last, whose line the name goes into
  private readonly occasionChips = new Map<Occasion, HTMLButtonElement>(); // pressed while theirs is the occasion
  private readonly myLyricsField = element("div", { className: "field", hidden: true },
    element("label", { htmlFor: "my-lyrics", textContent: words.make.myLyricsLabel }),
    this.myLyrics,
    element("p", { className: "hint", textContent: words.make.myLyricsHint }));
  private readonly length = element("select", { id: "length" },
    element("option", { value: "", textContent: words.make.lengthAuto }),
    ...LENGTH_CHOICES.map((seconds) => element("option", { value: String(seconds), textContent: words.make.lengthMinutes(seconds / 60) })));
  private readonly makeButton = element("button", { type: "submit", className: "primary", textContent: words.make.button });
  private readonly cancelButton = button(words.make.cancel, () => this.cancel());
  private readonly formMessage = element("p", { className: "form-message", attributes: { "aria-live": "polite" } });
  // A song of the person's that failed twice in a row offers a report (the failure reports' brief); a success resets it.
  private failuresInARow = 0;
  private readonly failureOffer = element("div", { className: "failure-offer", hidden: true });
  private readonly progressLine = element("p", { className: "progress-line" });
  // A bar of our own, not <progress>: it glides between the engine's half-second reports (styles.css › .bar).
  private readonly progressFill = element("span", { className: "bar-fill" });
  private readonly progressBar = element("div", { className: "bar", attributes: { role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100" } },
    this.progressFill);
  private readonly progressLeft = element("p", { className: "hint" });
  private readonly progress = element("div", { className: "progress", hidden: true, attributes: { "aria-live": "polite" } },
    this.progressLine, this.progressBar, this.progressLeft);
  private readonly songPanel = element("section", { className: "card song", attributes: { "aria-live": "polite" } });
  private readonly search = element("input", { type: "search", id: "song-search", placeholder: words.songs.search, hidden: true,
    attributes: { "aria-label": words.songs.search } });
  private readonly songList = element("ul", { className: "song-list" });
  private readonly songCount = element("span", { className: "count" });

  constructor(private readonly api: MusicApi, screen: HTMLElement, private readonly player: PlayerBar, private readonly phone: PhoneView) {
    // Fix this line (line-fix-view.ts): its state drawn in the lyrics; a fixed take joins the takes, the one shown kept
    // until "Line fixed: play it" is pressed.
    this.lineFix = new LineFixView(api, (fixed) => {
      if (fixed) void this.refreshSongs();
      else this.renderSong();
    }, (songId, from) => {
      this.selectedId = songId;
      void this.refreshSongs({ play: true, from });
    }, () => this.computer?.kind === "nvidia" && this.computer.memory_gb < RECOGNISER_KEPT_FROM_GB);
    this.bestTake = new BestTakeView(api, {
      takesOf: (song) => groupOf(this.groups, song.id)?.takes ?? [song],
      songByKey: (key) => this.songs.find((song) => takeKey(song) === key),
      refresh: () => this.refreshTakes(),
      play: (songId) => {
        this.selectedId = songId;
        this.renderSongList();
        this.renderSong({ play: true });
      },
      adopt: (requestId) => this.adopt(requestId),
      idle: () => this.ready && !this.making && !this.starting,
      announce: (text) => {
        // Emptied first and filled a moment later, so the same sentence twice is read twice; sentences that come
        // within that moment are read together, never one over the other.
        this.announcer.textContent = "";
        this.announcing.sentences.push(text);
        if (this.announcing.timer) clearTimeout(this.announcing.timer);
        this.announcing.timer = setTimeout(() => {
          this.announcer.textContent = this.announcing.sentences.join(" ");
          this.announcing = { sentences: [], timer: null };
        }, 100);
      },
    });
    this.cancelButton.hidden = true;
    // The fields scroll on their own above the footer, so nothing slides under Make song (check-layout.ts's overlaps).
    const form = element("form", { className: "card make", onsubmit: (event: SubmitEvent) => this.submit(event) }, element("div", { className: "make-fields" },
      element("h1", { textContent: words.make.heading }),
      element("div", { className: "field" },
        element("label", { htmlFor: "idea", textContent: words.make.ideaLabel }),
        this.idea,
        element("p", { className: "hint", id: "idea-hint", textContent: words.make.ideaHint }),
        element("div", { className: "examples", attributes: { role: "group", "aria-labelledby": "idea-hint" } },
          ...words.make.examples.map((example) => this.ideaChip(example, () => {
            this.occasion = null; // a style picked instead: no one's name to sing
            this.name.value = "";
            this.idea.focus();
          }))),
        element("p", { className: "hint", id: "occasion-hint", textContent: words.make.occasionHint }),
        element("div", { className: "examples", attributes: { role: "group", "aria-labelledby": "occasion-hint" } },
          ...words.make.occasions.map((occasion) => {
            const chip = this.ideaChip(occasion, () => {
              this.occasion = occasion;
              this.setLyricsChoice("write");
              this.name.focus();
            });
            this.occasionChips.set(occasion, chip);
            return chip;
          }))),
      this.nameField,
      this.lyricsChoices(),
      this.myLyricsField,
      element("div", { className: "field" }, element("label", { htmlFor: "length", textContent: words.make.lengthLabel }), this.length)),
      // Make song at the composer's foot, always in view, what it's doing and any failure above it.
      element("div", { className: "make-footer" },
        this.progress,
        this.formMessage,
        this.failureOffer,
        element("div", { className: "actions" }, this.makeButton, this.cancelButton)));
    const list = element("aside", { className: "card songs", attributes: { "aria-labelledby": "songs-heading" } },
      element("h2", { id: "songs-heading" }, words.songs.heading, " ", this.songCount),
      this.search,
      this.songList);
    screen.replaceChildren(this.notices, this.announcer, element("div", { className: "studio" },
      element("div", { className: "column column-make" }, form),
      element("div", { className: "column column-side" },
        element("div", { className: "column column-song" }, this.songPanel),
        element("div", { className: "column column-songs" }, list))));
    this.restoreDraft(); // after the form is on screen: the lyrics choices are found through it
    this.showOccasion(); // every occasion chip says whether it's pressed, from the start
    form.addEventListener("input", () => this.saveDraft());
    this.name.addEventListener("input", () => this.showOccasion()); // the line it will sing, as it's typed
    form.addEventListener("change", () => this.saveDraft());
    this.search.addEventListener("input", () => this.renderSongList());
    void this.api.appVersion().then((version) => {
      this.version = version;
    });
    void this.refreshSongs();
  }

  /** A chip that fills the idea box with the next of its ideas, starting from a random one each time the app
   * opens, so songs started from it don't all begin from the same line; then does what follows a pick. */
  private ideaChip(chip: { label: string; ideas: readonly string[] }, then: () => void): HTMLButtonElement {
    let next = Math.floor(Math.random() * chip.ideas.length);
    return button(chip.label, () => {
      this.idea.value = chip.ideas[next]!;
      next = (next + 1) % chip.ideas.length;
      then();
      this.showOccasion();
      this.saveDraft();
    }, "chip");
  }

  /** The occasion picked, pressed among its chips, and the name it asks for. */
  private showOccasion(): void {
    for (const [occasion, chip] of this.occasionChips) chip.setAttribute("aria-pressed", String(occasion === this.occasion));
    this.nameField.hidden = !this.occasion || this.lyricsChoice() !== "write";
    this.nameHint.textContent = words.make.nameHint(this.nameLine());
  }

  /** The line the chorus sings, once a name is typed for the occasion picked; null without one. */
  private nameLine(): string | null {
    const name = this.name.value.trim();
    return this.occasion && name ? this.occasion.line(name) : null;
  }

  /** The form as it was when the app last closed (draft.ts). */
  private restoreDraft(): void {
    const draft = readDraft();
    if (!draft) return;
    this.idea.value = draft.idea;
    this.name.value = draft.name;
    this.occasion = words.make.occasions.find((occasion) => occasion.label === draft.occasion) ?? null;
    this.myLyrics.value = draft.myLyrics;
    if (["write", "mine", "none"].includes(draft.lyricsChoice)) this.setLyricsChoice(draft.lyricsChoice as LyricsChoice);
    if ([...this.length.options].some((option) => option.value === draft.length)) this.length.value = draft.length; // after: the choice sets the lengths
    this.showOccasion();
  }

  private saveDraft(): void {
    keepDraft({ idea: this.idea.value, lyricsChoice: this.lyricsChoice(), myLyrics: this.myLyrics.value, length: this.length.value,
      name: this.name.value, occasion: this.occasion?.label ?? "" });
  }

  /** Ready to make songs, with what to warn about; null while the models load, the form already usable. */
  setReady(warnings: string[] | null, computer: Computer | null = null): void {
    this.ready = warnings !== null;
    if (computer) this.computer = computer;
    if (!this.making && !this.starting) {
      this.makeButton.disabled = !this.ready;
      this.makeButton.textContent = this.ready ? words.make.button : words.make.gettingReady;
      if (this.ready) this.progress.hidden = true;
      else this.showProgress(words.make.loadingModels, null);
    }
    if (warnings) this.showWarnings(warnings);
  }

  showWarnings(codes: string[]): void {
    const sentences = [...new Set(codes.map((code) => words.warnings[code]).filter((sentence): sentence is string => !!sentence))];
    this.notices.replaceChildren(...sentences.map((sentence) => element("p", { className: "notice", textContent: sentence })));
  }

  onProgress(progress: SongProgress): void {
    if (this.lineFix.onProgress(progress)) return; // Fix this line's own progress (line-fix-view.ts)
    if (progress.state === "timed" || progress.state === "heard") {
      this.onTimed(progress.song); // the lyrics drawn again: lit lines, or the marks of what was heard
      if (progress.state === "heard") this.bestTake.heard(progress.song);
      return;
    }
    if (this.bestTake.progress(progress)) return; // an extra take, made in the background
    if (progress.songId !== this.making?.songId) return;
    switch (progress.state) {
      case "writing":
        this.showProgress(words.make.writing, null);
        return;
      case "music": {
        this.making.musicStartedAt ??= Date.now();
        const percent = Math.round(progress.fraction * 100);
        this.showProgress(this.making.part ? words.make.redoing(this.making.part, percent) : words.make.music(percent), progress.fraction);
        if (this.making.showDraft) this.showDraft(progress.text);
        return;
      }
      case "done": {
        if (this.making.musicStartedAt && !this.making.part && this.making.timed) this.rememberTiming((Date.now() - this.making.musicStartedAt) / 1000);
        const from = this.making.playFrom;
        const wasRedo = this.making.part !== null;
        if (this.making.extras) this.bestTake.personsTake(progress.song);
        this.failuresInARow = 0;
        this.finishMaking("");
        this.selectedId = progress.song.id;
        void this.refreshSongs({ play: true, from }).then(() => {
          this.songPanel.scrollIntoView({ block: "nearest" });
          if (wasRedo) this.focusAgain("take"); // the panel was rebuilt around the new take
        });
        return;
      }
      case "cancelled":
        this.finishMaking(words.make.cancelled);
        this.renderSong();
        return;
      case "failed":
        this.finishMaking(errorWords(progress.error));
        this.failuresInARow += 1;
        if (this.failuresInARow >= 2) this.offerReport(errorWords(progress.error));
        this.renderSong();
        return;
    }
  }

  private lyricsChoices(): HTMLFieldSetElement {
    const choice = (value: LyricsChoice, label: string, checked = false) =>
      element("label", { className: "choice" },
        element("input", { type: "radio", name: "lyrics", value, checked, onchange: () => this.onLyricsChoice() }),
        label);
    return element("fieldset", { className: "field" },
      element("legend", { textContent: words.make.lyricsLegend }),
      element("div", { className: "choice-row" }, // in a row, so the button below stays in view on a small laptop
        choice("write", words.make.writeForMe, true),
        choice("mine", words.make.useMine),
        choice("none", words.make.noSinging)));
  }

  private lyricsChoice(): LyricsChoice {
    return (document.querySelector<HTMLInputElement>('input[name="lyrics"]:checked')?.value ?? "write") as LyricsChoice;
  }

  private setLyricsChoice(value: LyricsChoice): void {
    const radio = document.querySelector<HTMLInputElement>(`input[name="lyrics"][value="${value}"]`);
    if (radio) radio.checked = true;
    this.onLyricsChoice();
  }

  private onLyricsChoice(): void {
    this.myLyricsField.hidden = this.lyricsChoice() !== "mine";
    this.showOccasion();
    this.showLengths();
  }

  private lengthsOffered(): number[] {
    return this.lyricsChoice() === "none" ? EXACT_LENGTH_CHOICES : LENGTH_CHOICES;
  }

  /** The lengths for the lyrics chosen: exact ones for No singing, about ones for a song with words; a length
   * already picked becomes the nearest of the others. */
  private showLengths(): void {
    const exact = this.lyricsChoice() === "none";
    const picked = this.length.value;
    const offered = this.lengthsOffered();
    this.length.replaceChildren(
      element("option", { value: "", textContent: words.make.lengthAuto }),
      ...offered.map((seconds) => element("option", { value: String(seconds),
        textContent: exact ? words.make.lengthExactly(seconds) : words.make.lengthMinutes(seconds / 60) })));
    this.length.value = picked ? String(closest(offered, Number(picked))) : "";
  }

  private submit(event: SubmitEvent): void {
    event.preventDefault();
    const choice = this.lyricsChoice();
    if (choice === "mine" && !this.myLyrics.value.trim()) {
      this.formMessage.textContent = words.make.lyricsMissing;
      this.myLyrics.focus();
      return;
    }
    void this.make({
      idea: this.idea.value.trim(),
      lyrics: choice === "mine" ? this.myLyrics.value : null,
      instrumental: choice === "none",
      lengthSeconds: this.length.value ? Number(this.length.value) : null,
      seed: null,
      songKey: null,
      text: null,
      nameLine: this.nameField.hidden ? null : this.nameLine(),
    });
  }

  private async make(request: SongRequest): Promise<void> {
    await this.startMaking(() => this.api.makeSong(request), words.make.writing, { showDraft: true, part: null, playFrom: 0, extras: true });
  }

  /** Whether a song's progress is a take the best take first is making in the background (src/main.ts asks, so the
   * update's Restart isn't held for it). */
  isBackground(songId: string): boolean {
    return this.bestTake.isBackground(songId);
  }

  /** Where a song opens from the list: its take kept or newest, but never an extra take not yet seen, which the person
   * didn't choose (review, 2026-11-14). */
  private firstTake(takes: Song[], shown: Song): Song {
    return this.bestTake.isUnseen(shown) ? takes.filter((take) => !this.bestTake.isUnseen(take)).at(-1) ?? shown : shown;
  }

  /** Make another take: one already on its way or made in the background is the person's at once (BestTakeView). */
  private another(song: Song): void {
    if (!this.bestTake.claim(song)) void this.make(anotherTakeOf(song));
  }

  /** A take the best take first was making, claimed by Make another take: its progress is shown from where it is. */
  private adopt(requestId: string): void {
    this.setPartsEnabled(false);
    this.formMessage.textContent = "";
    this.makeButton.disabled = true;
    this.makeButton.textContent = words.make.making;
    this.cancelButton.hidden = false;
    this.showProgress(words.bestTake.claimed, null);
    this.making = { songId: requestId, musicStartedAt: null, showDraft: false, part: null, playFrom: 0, extras: true, timed: false };
  }

  /** A part of a take made again, as a new take of its song; the rest stays as it was. Its take
   * starts playing just before the part, so the change is heard at once. */
  /** Restyle (docs/features/takes-and-editing.md): the take made again in a style the person names, how far
   * from it in three steps; the original stays, and the new one is another take of the song. */
  private restyleForm(song: Song): HTMLFormElement {
    const text = words.restyle;
    const style = element("input", { id: "restyle-style", type: "text", maxLength: LONGEST_STYLE_CHARACTERS, placeholder: text.stylePlaceholder,
      autocomplete: "off" });
    const message = element("p", { className: "form-message", attributes: { "aria-live": "polite" } });
    const form: HTMLFormElement = element("form", {
      className: "card restyle", hidden: true,
      onsubmit: (event: SubmitEvent) => {
        event.preventDefault();
        if (!style.value.trim()) {
          message.textContent = text.styleMissing;
          style.focus();
          return;
        }
        const strength = (form.querySelector<HTMLInputElement>('input[name="restyle-strength"]:checked')?.value ?? "balanced") as RestyleStrength;
        form.hidden = true;
        void this.startMaking(() => this.api.restyle(song.id, style.value.trim(), strength), words.make.restyling(style.value.trim()),
          { showDraft: false, part: null, playFrom: 0, extras: false });
      },
    },
    element("h3", { textContent: text.heading }),
    element("div", { className: "field" },
      element("label", { htmlFor: "restyle-style", textContent: text.styleLabel }),
      style,
      element("div", { className: "examples", attributes: { role: "group", "aria-label": text.examplesLabel } },
        ...text.examples.map((example) => button(example.label, () => {
          style.value = example.style;
          message.textContent = "";
          style.focus();
        }, "chip")))),
    element("fieldset", { className: "field" },
      element("legend", { textContent: text.strengthLegend }),
      ...RESTYLE_STRENGTHS.map((strength) => element("label", { className: "choice" },
        element("input", { type: "radio", name: "restyle-strength", value: strength, checked: strength === "balanced" }),
        element("span", {}, element("strong", { textContent: text.strengths[strength].name }), ": ", text.strengths[strength].means)))),
    element("div", { className: "actions" },
      element("button", { type: "submit", className: "primary", textContent: text.button }),
      button(text.cancel, () => {
        form.hidden = true;
      }, "quiet")),
    message);
    return form;
  }

  private async redo(song: Song, part: SongPart, mode: RedoMode): Promise<void> {
    const stretch = part.stretch;
    if (!stretch) return;
    await this.startMaking(() => this.api.redoPart(song.id, stretch.start, stretch.end, mode, part.name), words.make.redoing(part.name, 0),
      { showDraft: false, part: part.name, playFrom: Math.max(0, stretch.start - 2), extras: false });
  }

  /** One song or redo at a time: the form shows its progress and a way to cancel it. */
  private async startMaking(start: () => Promise<string>, firstLine: string,
    how: { showDraft: boolean; part: string | null; playFrom: number; extras: boolean }): Promise<void> {
    if (this.making || this.starting) return;
    this.bestTake.beforePress(); // the person's press first: an extra take on its way is called off
    this.starting = true;
    this.setPartsEnabled(false);
    this.formMessage.textContent = "";
    this.failureOffer.hidden = true; // a new press: the offer goes, the count of failures stays until a song is made
    this.makeButton.disabled = true;
    this.makeButton.textContent = words.make.making;
    this.cancelButton.hidden = false;
    this.showProgress(firstLine, null);
    try {
      this.making = { songId: await start(), musicStartedAt: null, ...how, timed: true };
    } catch (error) {
      console.error("make_song_refused", error);
      this.finishMaking(errorWords("other"));
    } finally {
      this.starting = false;
    }
  }

  /** Redo and Restyle wait while a song or another redo is made: one at a time, and said so by the buttons. */
  private setPartsEnabled(enabled: boolean): void {
    for (const button of this.songPanel.querySelectorAll<HTMLButtonElement>(".lyrics .redo, .restyle button[type=submit]")) button.disabled = !enabled;
  }

  private cancel(): void {
    if (this.making) void this.api.cancel(this.making.songId);
  }

  /** After a second failure in a row: what a report carries and one press to it, the form opened with the log shown
   * and ticked and the failure begun in the message. */
  private offerReport(failure: string): void {
    this.failureOffer.replaceChildren(
      element("p", { className: "hint", textContent: `${words.failureReport.twice} ${words.failureReport.contains}` }),
      button(words.failureReport.send, () => openFeedback(this.api, required<HTMLDialogElement>("#feedback"),
        { kind: "problem", message: words.failureReport.begun(failure), withDetails: true, afterFailure: true })));
    this.failureOffer.hidden = false;
  }

  private finishMaking(message: string): void {
    this.making = null;
    this.setPartsEnabled(true);
    this.makeButton.disabled = !this.ready;
    this.makeButton.textContent = this.ready ? words.make.button : words.make.gettingReady;
    this.cancelButton.hidden = true;
    this.progress.hidden = true;
    this.progressFill.style.width = "0%"; // hidden, so the next song's bar starts empty instead of running back
    this.formMessage.textContent = message;
  }

  private showProgress(line: string, fraction: number | null): void {
    this.progress.hidden = false;
    this.progressLine.textContent = line;
    const wasWaiting = this.progressBar.classList.contains("waiting");
    this.progressBar.classList.toggle("waiting", fraction === null);
    if (fraction === null) {
      this.progressBar.removeAttribute("aria-valuenow");
      this.progressFill.style.removeProperty("width"); // the slice's own width (styles.css), not the last measure's
    } else {
      this.progressBar.setAttribute("aria-valuenow", String(Math.round(fraction * 100)));
      // From the sweeping slice to a measure: there at once, not run back from the slice's width.
      if (wasWaiting) this.progressFill.style.transition = "none";
      this.progressFill.style.width = `${fraction * 100}%`;
      if (wasWaiting) {
        void this.progressFill.offsetWidth;
        this.progressFill.style.transition = "";
      }
    }
    const typical = this.musicSeconds.length ? this.musicSeconds.reduce((a, b) => a + b) / this.musicSeconds.length : null;
    const left = fraction !== null && typical !== null ? Math.max(1, Math.round(typical * (1 - fraction))) : null;
    this.progressLeft.textContent = left !== null ? words.make.secondsLeft(left) : "";
  }

  private rememberTiming(seconds: number): void {
    this.musicSeconds.push(seconds);
    if (this.musicSeconds.length > TIMINGS_KEPT) this.musicSeconds.shift();
  }

  /** The lyrics, shown as soon as they're written, while the music is made. */
  private showDraft(text: SongText): void {
    if (this.songPanel.dataset.draft === "true") return;
    this.songPanel.dataset.draft = "true";
    this.songPanel.replaceChildren(element("h2", { textContent: words.song.lyrics }), lyricsBlock(text.lyrics));
    this.songPanel.parentElement?.scrollTo({ top: 0 });
    // Below the form in a narrow window, brought into view; beside it, left where it is (scrolled "nearest",
    // it moved its column a few pixels out of line with the others: the store screenshots, 2026-11-11).
    if (this.songPanel.getBoundingClientRect().top > innerHeight) this.songPanel.scrollIntoView({ block: "nearest" });
  }

  private async refreshSongs(options: { play?: boolean; from?: number } = {}): Promise<void> {
    await this.readSongs();
    this.renderSongList();
    this.renderSong(options);
  }

  /** For a take the best take first made in the background: the list, and the shown song's takes and line, drawn
   * again in place and nothing else, so a form being filled, a message just shown or a rename stays as it was
   * (the check's "Saved:" message was wiped when the whole panel was drawn again, 2026-11-14). */
  private async refreshTakes(): Promise<void> {
    await this.readSongs();
    redrawKeepingFocus(this.songList, () => this.renderSongList());
    const shown = this.shown;
    if (!shown) return;
    const takes = groupOf(this.groups, shown.song.id)?.takes ?? [shown.song];
    redrawKeepingFocus(shown.takes, () => shown.takes.replaceChildren(...this.takesAndOffer(shown.song, takes)));
    const number = takes.findIndex((take) => take.id === shown.song.id) + 1;
    this.player.setTake(takes.length > 1 ? words.player.takeOf(number, takes.length) : null);
  }

  private async readSongs(): Promise<void> {
    try {
      this.songs = await this.api.songs();
      this.songsUnreadable = false;
    } catch (error) {
      console.error("songs_unreadable", error);
      this.songs = [];
      this.songsUnreadable = true;
    }
    this.songs = this.songs.map((song) => {
      const lines = this.timedLines.get(takeKey(song));
      return lines !== undefined && song.lines === null ? { ...song, lines } : song;
    });
    this.groups = groupTakes(this.songs);
  }

  /** The takes row, when there's more than one, and the best take first's line, if it has one. */
  private takesAndOffer(song: Song, takes: Song[]): HTMLElement[] {
    this.bestTake.seen(song); // an extra take the person is on is no longer news
    const offer = this.bestTake.panelLine(song);
    return [...(takes.length > 1 ? [this.takesRow(song, takes)] : []), ...(offer ? [offer] : [])];
  }

  /** The songs, newest first, each with its length, tempo, key and date; a search narrows them by
   * title, idea or lyrics. */
  private renderSongList(): void {
    this.songCount.textContent = this.groups.length ? String(this.groups.length) : "";
    this.search.hidden = this.groups.length === 0;
    const query = this.search.value.trim().toLowerCase();
    const matches = (take: Song) => [take.title, take.idea, take.text.lyrics].some((text) => text.toLowerCase().includes(query));
    const groups = query ? this.groups.filter(({ takes }) => takes.some(matches)) : this.groups;
    const emptyLine = query ? words.songs.noMatch : this.songsUnreadable ? words.songs.unreadable : words.songs.empty;
    this.songList.replaceChildren(...(groups.length
      ? groups.map(({ takes, shown }) => element("li", {},
        element("button", {
          type: "button",
          className: "song-item",
          dataset: { focusKey: shown.songKey },
          attributes: takes.some((take) => take.id === this.selectedId) ? { "aria-current": "true" } : {},
          onclick: () => this.pick(this.firstTake(takes, shown).id, "list"),
        },
        element("span", { className: "song-item-title", textContent: shown.title }),
        element("span", { className: "hint", textContent: [songLength(shown.lengthSeconds), shown.text.bpm ? words.song.tempo(shown.text.bpm) : "",
          shown.text.key ?? "", shortDate(takes.at(-1)!.madeAt), takes.length > 1 ? words.songs.takes(takes.length) : ""].filter(Boolean).join(" · ") }))))
      : [element("li", { className: "hint", textContent: emptyLine })]));
    this.markPlaying();
  }

  /** The row of the song playing shows bars moving to the music; paused, they go. */
  private markPlaying(): void {
    for (const bars of this.songList.querySelectorAll(".playing")) bars.remove();
    if (!this.shown || this.shown.audio.paused) return;
    this.songList.querySelector('.song-item[aria-current="true"] .song-item-title')?.append(
      element("span", { className: "playing", attributes: { "aria-hidden": "true" } }, element("span"), element("span"), element("span")));
  }

  /** A song picked from the list: shown at once from what's loaded, and kept on screen while
   * another is made, instead of the new song's lyrics replacing it (review, 2026-11-02). */
  private pick(songId: string, focus: "list" | "take"): void {
    this.selectedId = songId;
    if (this.making) this.making.showDraft = false;
    this.renderSongList();
    this.renderSong();
    this.focusAgain(focus);
  }

  /** Back on the control just pressed, which the panel or the list was rebuilt without, so a
   * keyboard isn't sent back to the top of the page (review, 2026-11-04). */
  private focusAgain(focus: "list" | "take"): void {
    const selector = focus === "list" ? '.song-item[aria-current="true"]' : '.take[aria-pressed="true"]';
    (focus === "list" ? this.songList : this.songPanel).querySelector<HTMLElement>(selector)?.focus();
  }

  private renderSong(options: { play?: boolean; from?: number } = {}): void {
    const song = this.songs.find((candidate) => candidate.id === this.selectedId);
    delete this.songPanel.dataset.draft;
    const before = this.shown;
    before?.listening.abort();
    before?.lyricsListening.abort();
    this.shown = null;
    if (!song) {
      this.player.hide();
      this.songPanel.replaceChildren(element("h2", { textContent: words.song.lyrics }),
        element("p", { className: "hint", textContent: words.song.lyricsEmpty }));
      return;
    }
    const title = element("h2", { textContent: song.title });
    const titleRow = element("div", { className: "title-row" }, title, button(words.song.rename, () => this.startRename(song, titleRow), "quiet"));
    // The take's player: the player bar at the window's foot shows and drives it (player-bar.ts).
    const audio = element("audio", { src: songUrl(song.id), autoplay: options.play ?? false });
    // Another take of the same song, or the same take kept, plays on from the same moment, so two
    // takes compare at one spot (Ohm Studio's Take Lab); a take just made starts at its beginning.
    if (before && before.song.songKey === song.songKey && !options.play) {
      const [time, playing] = [before.audio.currentTime, !before.audio.paused];
      audio.addEventListener("loadedmetadata", () => {
        audio.currentTime = Math.min(time, audio.duration || time);
        if (playing) void audio.play();
      }, { once: true });
    }
    if (options.from) {
      const from = options.from;
      audio.addEventListener("loadedmetadata", () => { audio.currentTime = from; }, { once: true });
    }
    const listening = new AbortController();
    for (const change of ["play", "pause", "ended"]) audio.addEventListener(change, () => this.markPlaying(), { signal: listening.signal });
    const lyricsListening = new AbortController();
    const takes = groupOf(this.groups, song.id)?.takes ?? [song];
    this.shown = { song, audio, listening, lyrics: this.lyricsOf(song, audio, lyricsListening.signal), lyricsListening, saves: this.saveButtons(song),
      takes: element("div", { className: "takes-and-offer" }, ...this.takesAndOffer(song, takes)) };
    const about = [song.text.caption, song.text.bpm ? words.song.tempo(song.text.bpm) : "", song.text.key].filter(Boolean);
    const takeNumber = takes.findIndex((take) => take.id === song.id) + 1;
    this.player.show(song, audio, takes.length > 1 ? words.player.takeOf(takeNumber, takes.length) : null);
    this.songMessage = element("p", { className: "hint song-message", attributes: { "aria-live": "polite" } });
    const restyle = this.restyleForm(song);
    this.songPanel.replaceChildren(
      titleRow,
      element("p", { className: "hint", textContent: words.song.madeIn(songLength(song.lengthSeconds), shortDate(song.madeAt), Math.round(song.secondsToMake)) }),
      ...lengthNotes(song),
      this.shown.takes,
      // Every action in view, in two named groups (no hidden menus, no wall of equal boxes).
      actionGroup("remake-group", words.song.remakeGroup, element("div", { className: "song-actions" },
        button(words.song.another, () => this.another(song)),
        button(words.song.restyle, () => {
          restyle.hidden = !restyle.hidden;
          if (!restyle.hidden) restyle.querySelector("input")?.focus();
        }),
        button(words.song.remake, () => this.remake(song)))),
      restyle,
      actionGroup("save-group", words.song.saveGroup, this.shown.saves),
      this.songMessage,
      element("h3", { textContent: words.song.lyrics }),
      this.shown.lyrics,
      // How it was made: the record kept beside the song, in words (docs/features/player-and-library.md).
      element("details", {}, element("summary", { textContent: words.song.howMade }),
        element("p", { textContent: words.song.madeWith(this.version) }),
        ...(song.madeFrom ? [element("p", { textContent: madeFromWords(song.madeFrom, takes) })] : []),
        element("p", { textContent: song.idea.trim() ? words.song.fromIdea(song.idea.trim()) : words.song.fromSurprise }),
        ...about.map((line) => element("p", { textContent: line })),
        element("p", { textContent: words.settingsDialog.rightsShort })),
      element("div", { className: "song-links" },
        button(words.song.showInFolder, () => void this.api.showInFolder(song.id), "quiet"),
        // Microsoft's policy 11.16: a way to report what the AI made (docs/features/feedback-and-support.md).
        button(words.song.report, () => openFeedback(this.api, required<HTMLDialogElement>("#feedback"), { topic: "song_report" }), "quiet"),
        button(takes.length > 1 ? words.song.moveTakeToTrash : words.song.moveToTrash, () => void this.moveToTrash(song, takes), "quiet")));
    this.markPlaying(); // the take before stopped with its player: its bars go
    // Another song opens at its top; another take of the same song keeps the place, to compare them there.
    // Kept, the column's scroll showed a new song mid-lyrics, its title and takes out of view (2026-11-11).
    if (before?.song.songKey !== song.songKey) this.songPanel.parentElement?.scrollTo({ top: 0 });
  }

  /** The song's shape as blocks to play from, then its lyrics, lit as they're sung. */
  private lyricsOf(song: Song, audio: HTMLAudioElement, signal: AbortSignal): HTMLElement {
    if (song.instrumental) return element("p", { className: "hint", textContent: words.song.noSinging });
    const rows = timeLyrics(song.text.lyrics, song.lines);
    const parts = songParts(rows, song.lengthSeconds);
    const redo = (part: SongPart, mode: RedoMode) => void this.redo(song, part, mode);
    const busy = this.making !== null || this.starting;
    const fix = (heardIndex: number, from: number) => this.lineFix.under(song, heardIndex, from, busy);
    return element("div", { className: "lyrics-area" },
      ...heardNotes(song, (heardIndex) => !this.lineFix.answered(song, heardIndex)),
      partsStrip(parts, audio, signal),
      lyricsBlock(song.text.lyrics, song.lines, { audio, lengthSeconds: song.lengthSeconds, redo, busy, signal, heard: song.heard, fix }));
  }

  /** A take's lines, timed after it was done (song_lines): its lyrics now light up, play from a press
   * and offer their parts to redo, without the music stopping. */
  private onTimed(timed: Song): void {
    this.timedLines.set(takeKey(timed), timed.lines);
    const same = (song: Song) => takeKey(song) === takeKey(timed);
    this.songs = this.songs.map((song) => (same(song) ? timed : song));
    this.groups = groupTakes(this.songs);
    if (!this.shown || !same(this.shown.song)) return;
    this.shown.lyricsListening.abort();
    const lyricsListening = new AbortController();
    const lyrics = this.lyricsOf(timed, this.shown.audio, lyricsListening.signal);
    this.shown.lyrics.replaceWith(lyrics);
    const saves = this.saveButtons(timed); // the lyric files, once there are times to put in them
    this.shown.saves.replaceWith(saves);
    this.shown = { ...this.shown, song: timed, lyrics, lyricsListening, saves };
  }

  /** The song's takes, numbered: the one playing pressed, the one kept starred, and a way to keep this one. */
  private takesRow(song: Song, takes: Song[]): HTMLElement {
    return element("div", { className: "takes", attributes: { role: "group", "aria-label": words.song.takes } },
      element("span", { className: "takes-label", textContent: words.song.takes }),
      ...takes.map((take, index) => element("button", {
        type: "button",
        className: "chip take",
        dataset: { focusKey: take.id },
        textContent: take.kept ? `${index + 1} ★` : String(index + 1),
        attributes: { "aria-pressed": String(take.id === song.id), "aria-label": words.song.takeLabel(index + 1, take.kept) },
        onclick: () => this.pick(take.id, "take"),
      })),
      ...(song.kept ? [] : [button(words.song.keepTake, () => void this.keepTake(song), "quiet")]));
  }

  private async keepTake(song: Song): Promise<void> {
    try {
      await this.api.keepTake(song.id);
    } catch (error) {
      console.error("keep_take_failed", error);
      if (this.songMessage) this.songMessage.textContent = words.song.keepFailed;
      return;
    }
    await this.refreshSongs();
    this.focusAgain("take");
  }

  /** Save as MP3 and as WAV, side by side, and a line saying where the copy went. */
  private saveButtons(song: Song): HTMLElement {
    const message = element("p", { className: "hint save-message", attributes: { "aria-live": "polite" } });
    // Its lyrics as timed files once its lines are timed (lyric-files.ts), each line every time it's sung.
    const cues = song.instrumental ? [] : cuesOf(timeLyrics(song.text.lyrics, song.lines, song.heard));
    const fileOf = async (format: ExportFormat | LyricFormat): Promise<Uint8Array> => format === "lrc" || format === "srt"
      ? new TextEncoder().encode(format === "lrc" ? lrcFile(song.title, APP_NAME, cues) : srtFile(cues))
      : songFile(song, format);
    const save = async (format: ExportFormat | LyricFormat, chosen: HTMLButtonElement) => {
      const label = chosen.textContent;
      chosen.disabled = true;
      chosen.textContent = words.song.saving;
      try {
        const where = await this.api.saveCopy(song.id, format, await fileOf(format));
        message.textContent = where ? words.song.saved(where) : "";
      } catch (error) {
        console.error("save_copy_failed", error);
        message.textContent = words.song.saveFailed;
      } finally {
        chosen.disabled = false;
        chosen.textContent = label;
      }
    };
    const mp3: HTMLButtonElement = button(words.song.saveMp3, () => void save("mp3", mp3));
    const wav: HTMLButtonElement = button(words.song.saveWav, () => void save("wav", wav));
    const lrc: HTMLButtonElement = button(words.song.saveLrc, () => void save("lrc", lrc));
    const srt: HTMLButtonElement = button(words.song.saveSrt, () => void save("srt", srt));
    // The sharing loop first (the lyric video's brief): the video and the phone, a row above the files.
    const video = button(words.song.saveVideo, () => void openLyricVideo(this.api, required<HTMLDialogElement>("#video"), song));
    const phone = button(words.phone.send, () => void this.phone.open(song.id));
    return element("div", {}, element("div", { className: "save-buttons" }, video, phone, mp3, wav, ...(cues.length ? [lrc, srt] : [])), message);
  }

  private startRename(song: Song, row: HTMLElement): void {
    const input = element("input", { type: "text", value: song.title, maxLength: 60, attributes: { "aria-label": words.song.titleLabel } });
    const save = async () => {
      try {
        const renamed = await this.api.rename(song.id, input.value);
        this.selectedId = renamed.id;
        await this.refreshSongs();
      } catch (error) {
        console.error("rename_failed", error);
        this.renderSong();
        if (this.songMessage) this.songMessage.textContent = words.song.renameFailed;
      }
    };
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") void save();
      if (event.key === "Escape") this.renderSong();
    });
    row.replaceChildren(input, button(words.song.save, () => void save(), "primary"), button(words.song.cancel, () => this.renderSong(), "quiet"));
    input.select();
  }

  private remake(song: Song): void {
    this.idea.value = song.idea;
    this.name.value = ""; // the lyrics come back as they are, the line already in them
    this.occasion = null;
    this.setLyricsChoice(song.instrumental ? "none" : "mine");
    this.myLyrics.value = song.instrumental ? "" : song.text.lyrics;
    this.length.value = String(closest(this.lengthsOffered(), song.lengthSeconds));
    this.saveDraft();
    (song.instrumental ? this.idea : this.myLyrics).focus();
  }

  /** One take to the Trash; the song's newest take left takes its place. */
  private async moveToTrash(song: Song, takes: Song[]): Promise<void> {
    try {
      await this.api.moveToTrash(song.id);
    } catch (error) {
      console.error("move_to_trash_failed", error);
      if (this.songMessage) this.songMessage.textContent = words.song.trashFailed;
      return;
    }
    const left = takes.filter((take) => take.id !== song.id);
    this.selectedId = (left.filter((take) => !this.bestTake.isUnseen(take)).at(-1) ?? left.at(-1))?.id ?? null;
    await this.refreshSongs();
  }
}

/** A named group of the song's actions: its name small above its buttons, read as the group's name. */
function actionGroup(id: string, name: string, body: HTMLElement): HTMLElement {
  return element("div", { className: "action-group", attributes: { role: "group", "aria-labelledby": id } },
    element("p", { className: "action-group-name", id, textContent: name }), body);
}

/** When the words needed more time than the length chosen, the song says so once, under its title
 * (docs/features/lyrics.md › Decided): made longer, or, past the longest song, how many lines may not fit. */
function lengthNotes(song: Song): HTMLElement[] {
  const notes: string[] = [];
  if (song.lengthRaisedFrom !== null) notes.push(words.song.lengthRaised(songLength(song.lengthSeconds), songLength(song.lengthRaisedFrom)));
  if (song.linesBeyondLength > 0) notes.push(words.song.linesBeyond(song.linesBeyondLength, songLength(song.lengthSeconds)));
  return notes.map((note) => element("p", { className: "notice song-note", textContent: note }));
}

/** The same song again: its words, style, tempo and key kept, a new take of the music. */

/** The song's parts as blocks sized to their length (Suno's editor shows a song's shape this way):
 * the one being sung is marked, and pressing one plays from it. A part whose lines weren't timed stays in
 * its place, dimmed and not pressable, so the numbering never skips ("Chorus 1, Bridge, Chorus 3" read
 * as a bug: the store screenshots, 2026-11-11). Nothing when no part is timed yet. */
function partsStrip(parts: SongPart[], audio: HTMLAudioElement, signal: AbortSignal): HTMLElement | null {
  const timed = parts.flatMap((part) => (part.stretch ? [{ name: part.name, stretch: part.stretch }] : []));
  if (!timed.length) return null;
  const untimed = (name: string) => element("span", { className: "part untimed", textContent: name, title: words.song.partNotTimed(name),
    attributes: { "aria-label": words.song.partNotTimed(name) } });
  const blocks = timed.map(({ name, stretch }) => {
    const block = element("button", {
      type: "button", className: "part", textContent: name, title: name,
      attributes: { "aria-label": words.song.playPart(name) },
      onclick: () => {
        audio.currentTime = stretch.start;
        void audio.play();
      },
    });
    block.style.flexGrow = String(Math.max(1, stretch.end - stretch.start));
    return block;
  });
  audio.addEventListener("timeupdate", () => {
    for (const [index, { stretch }] of timed.entries()) {
      blocks[index]!.classList.toggle("now", audio.currentTime >= stretch.start && audio.currentTime < stretch.end);
    }
  }, { signal });
  // Only parts with lines to sing: an instrumental break or a stage direction ("Final synth chord fades out")
  // isn't a part to play from or redo.
  let next = 0;
  const shown = parts.filter((part) => part.sung).map((part) => (part.stretch ? blocks[next++]! : untimed(part.name)));
  const strip = element("div", { className: "parts", attributes: { role: "group", "aria-label": words.song.parts } }, ...shown);
  // Sized to their lengths, the blocks show the song's shape on one row. Parts that need more rows go into an
  // even grid instead, as each row would stretch its own blocks: a wide Bridge beside a narrow Chorus 3 (the store
  // pictures, 2026-11-12). Measured in the row's own layout whenever the strip's width changes, never its height,
  // which the grid changes.
  let width = -1;
  const rows = new ResizeObserver(([entry]) => {
    if (!entry || entry.contentRect.width === width) return;
    width = entry.contentRect.width;
    strip.classList.remove("wrapped");
    const top = (strip.firstElementChild as HTMLElement).offsetTop;
    strip.classList.toggle("wrapped", [...strip.children].some((block) => (block as HTMLElement).offsetTop !== top));
  });
  rows.observe(strip);
  signal.addEventListener("abort", () => rows.disconnect());
  return strip;
}

/** Once the take is heard: how many lines the singer skipped, and the two things that help, above the
 * lyrics where the marks are (docs/features/lyrics.md). Here rather than under the title, as the lyrics
 * are what's drawn again when the hearing comes (onTimed). */
function heardNotes(song: Song, offered: (heardIndex: number) => boolean): HTMLElement[] {
  // Heard but not followed: no marks, and no times from the hearing; a take with almost no words heard has the best
  // take first's own words instead (best-take-view.ts).
  if (song.mostlyUnheard && !song.littleSinging) {
    const sung = timeLyrics(song.text.lyrics, song.lines).filter((row) => !row.part && row.text.trim());
    const lit = sung.filter((row) => row.time).length;
    const note = lit === 0 ? words.song.notFollowed : lit < sung.length ? words.song.notFollowedSome : words.song.notFollowedLit;
    return [element("p", { className: "notice song-note", textContent: note })];
  }
  const skipped = song.heard?.filter(heardSkipped).length ?? 0;
  if (!skipped) return [];
  // The notice says what the screen offers: Fix this line only while a line still shows its button (or is fixing).
  const fixable = [...fixPlan(timeLyrics(song.text.lyrics, song.lines, song.heard), song.heard, song.lines ?? []).fixable].filter(offered).length;
  return [element("p", { className: "notice song-note", textContent: fixable ? words.song.linesNotSungFixable(skipped) : words.song.linesNotSung(skipped) })];
}

/** Which skipped lines Fix this line offers, from the lyric rows: each sung line's place in the hearing (which counts
 * every written line that isn't a part's name: lyric-lines.ts › timeLyrics), the parts none of whose lines were sung
 * (pointed to Redo, never fixed line by line), and the skipped lines outside those parts the take's own singing can put
 * back (sung-elsewhere.ts › fixableLine, by the take's line times `lines`). */
function fixPlan(rows: LyricRow[], heard: HeardLine[] | null, lines: LyricLine[]): { heardIndex: Map<number, number>; partNumber: Map<number, number>; unsungParts: Set<number>; fixable: Set<number> } {
  const heardIndex = new Map<number, number>();
  const partNumber = new Map<number, number>(); // a part's row and each of its lines' rows: the part's number
  let counted = -1;
  let part = -1;
  rows.forEach((row, index) => {
    if (row.part) partNumber.set(index, ++part);
    else if (row.text.trim()) {
      heardIndex.set(index, ++counted);
      partNumber.set(index, part);
    }
  });
  const linesOf = (number: number) => [...heardIndex.keys()].filter((index) => partNumber.get(index) === number).map((index) => rows[index]!);
  const unsungParts = new Set([...new Set([...heardIndex.keys()].map((index) => partNumber.get(index)!))].filter((number) => {
    const lines = linesOf(number);
    return lines.length >= 2 && lines.every((line) => line.heard !== null && heardSkipped(line.heard));
  }));
  const fixable = new Set(heard ? [...heardIndex].filter(([index, place]) => {
    const row = rows[index]!;
    return row.heard !== null && heardSkipped(row.heard) && !unsungParts.has(partNumber.get(index)!) && fixableLine(heard, lines, place);
  }).map(([, place]) => place) : []);
  return { heardIndex, partNumber, unsungParts, fixable };
}

/** The lyrics; with a player and the engine's timings, the line being sung lights up, a line pressed
 * plays the song from it, and a part whose lines were timed can be made again. Once the recognizer has
 * heard the take, a line it never sang is marked, and one sung twice, and the lit line follows the singing
 * where it went back to a part (docs/features/lyrics.md). */
function lyricsBlock(lyrics: string, timed: LyricLine[] | null = null,
  song: { audio: HTMLAudioElement; lengthSeconds: number; redo: (part: SongPart, mode: RedoMode) => void; busy: boolean; signal: AbortSignal; heard?: HeardLine[] | null;
    fix?: (heardIndex: number, from: number) => HTMLElement } | null = null): HTMLElement {
  const audio = song?.audio ?? null;
  const rows = timeLyrics(lyrics, timed, song?.heard ?? null);
  const parts = song ? songParts(rows, song.lengthSeconds) : [];
  let partIndex = 0;
  const singing = audio ? whenSung(rows) : [];
  const firstSung = new Map<number, number>(); // a line pressed plays from its first time sung
  for (const { row, time } of singing) if (!firstSung.has(row)) firstSung.set(row, time.start);
  const shownLines: HTMLElement[] = [];
  const markOf = (row: LyricRow): { text: string; spoken: string; className: string } | null => {
    const verdict = row.heard;
    if (!verdict) return null;
    if (heardSkipped(verdict)) return { text: words.song.notSung, spoken: words.song.notSung, className: "not-sung" };
    if (verdict.sung >= 2) return { text: words.song.sungTimes(verdict.sung), spoken: words.song.sungTimesSpoken(verdict.sung), className: "sung-again" };
    return null;
  };
  const plan = fixPlan(rows, song?.heard ?? null, timed ?? []);
  const redoButton = (label: string, spoken: string, part: SongPart, mode: RedoMode) =>
    element("button", { type: "button", className: "quiet redo", textContent: label, disabled: song!.busy,
      attributes: { "aria-label": spoken }, onclick: () => song!.redo(part, mode) });
  const block = element("p", { className: "lyrics" }, ...rows.map((row, index) => {
    if (row.part) {
      const part = parts[partIndex++];
      // Its name, and what plays in it when the lyrics say (lyric-lines.ts › LyricRow.note), one shape for every part.
      const label = [element("span", { textContent: shortPartName(row.text) }),
        ...(row.note ? [element("span", { className: "part-note", textContent: ` · ${row.note}` })] : [])];
      // A part none of whose lines were sung: said once, under its name, where its Redo is (Fix this line can't sing a part).
      const unsung = plan.unsungParts.has(plan.partNumber.get(index)!)
        ? [element("span", { className: "line-fix line-fix-note", textContent: words.lineFix.wholePart })] : [];
      if (!part?.stretch || !song) return element("span", { className: "lyrics-part-group" }, element("span", { className: "lyrics-part" }, ...label), ...unsung);
      // Two ways to make the part again (docs/features/takes-and-editing.md): keeping its beat, or with new music.
      return element("span", { className: "lyrics-part-group" }, element("span", { className: "lyrics-part with-redo" }, element("span", {}, ...label),
        element("span", { className: "part-actions" },
          redoButton(words.song.redo, words.song.redoLabel(part.name), part, "keep_beat"),
          redoButton(words.song.redoNew, words.song.redoNewLabel(part.name), part, "new_idea"))), ...unsung);
    }
    const start = firstSung.get(index);
    const mark = markOf(row);
    const line = start === undefined || !audio
      ? element("span", { className: "lyrics-line", attributes: mark ? { "aria-label": `${row.text}, ${mark.spoken}` } : {} }, element("span", { textContent: row.text }))
      : element("button", {
        type: "button", className: "lyrics-line timed",
        attributes: { "aria-label": mark ? `${words.song.playFrom(row.text)}, ${mark.spoken}` : words.song.playFrom(row.text) },
        onclick: () => {
          audio.currentTime = start;
          void audio.play();
        },
      }, element("span", { textContent: row.text }));
    shownLines[index] = line;
    const shown = element("span", { className: mark ? `lyrics-row ${mark.className}` : "lyrics-row" }, line);
    if (mark) shown.append(element("span", { className: "line-mark", textContent: mark.text, attributes: { "aria-hidden": "true" } }));
    const place = plan.heardIndex.get(index);
    // Fix this line on the line beneath, so the mark keeps its place at the row's edge whatever the fix is doing.
    if (song?.fix && place !== undefined && plan.fixable.has(place)) {
      return element("span", { className: "lyrics-row-group" }, shown, song.fix(place, row.time?.start ?? start ?? 0));
    }
    return shown;
  }));
  const sung = singing.map(({ row, time }) => ({ line: shownLines[row]!, time }));
  let lit: HTMLElement | null = null;
  song?.audio.addEventListener("timeupdate", () => {
    const now = sung[lineAt(sung.map((entry) => entry.time), song.audio.currentTime)]?.line ?? null;
    if (now === lit) return;
    lit?.classList.remove("now-sung");
    now?.classList.add("now-sung");
    lit = now;
  }, { signal: song.signal });
  return block;
}

/** Which take a redone, restyled or line-fixed take came from, by its number among the song's takes, and how. */
function madeFromWords(from: TakeSource, takes: Song[]): string {
  const number = takes.findIndex((take) => take.madeAt === from.takeMadeAt) + 1 || null;
  switch (from.kind) {
    case "redo": return words.song.redoneFrom(from.part, number, from.mode);
    case "restyle": return words.song.restyledFrom(from.style, number, from.strength);
    case "line-fix": return words.song.lineFixedFrom(from.line, number);
  }
}

/** A take, the same through renames: its song and the moment it was made (library.ts › setLines). */
function closest(choices: number[], value: number): number {
  return choices.reduce((best, choice) => (Math.abs(choice - value) < Math.abs(best - value) ? choice : best));
}
