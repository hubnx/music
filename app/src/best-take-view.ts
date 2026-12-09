/**
 * The best take first in the studio (its rules: src/best-take.ts).
 * Once the person's take is heard, another of the same words is made in the background, as many as the computer's
 * pace and battery allow; once one is heard, the panel says so when it sang more than the take on screen.
 * *Make another take* claims a take of the same words already on its way or made, so nothing is thrown away and the
 * press costs nothing; any other press (a new song, Redo, Restyle) calls it off at once, and the engine stops it at
 * its next mark, and skips its lyric timing, so no press waits behind it (SongEngine.makeSong › background). Takes are
 * followed by their lasting key (takes.ts › takeKey), as a rename changes their ids (review, 2026-11-14). The studio
 * calls it where a take of the person's is done, a take is heard, a press is made, *Make another take* is pressed,
 * and the song's panel is drawn.
 */
import { extrasAllowed, GUARD_RETRIES, offerFor, voiceless, worthOffering, type Power } from "./best-take.ts";
import { button, element, required } from "./dom.ts";
import { openFeedback } from "./feedback-view.ts";
import type { MusicApi, Song, SongProgress } from "./shared/app-api.ts";
import { takeKey } from "./takes.ts";
import { words } from "./words.ts";

/** What the studio does for it. */
export interface StudioHooks {
  takesOf(song: Song): Song[]; // the song's takes, in their order (Take 1, 2…)
  songByKey(key: string): Song | undefined;
  refresh(): Promise<void>; // the songs read again, and the takes and this line drawn again in place
  play(songId: string): void; // a take picked and played
  adopt(requestId: string): void; // a claimed take's progress shown as the person's own
  idle(): boolean; // the engine ready and nothing of the person's being made
  announce(text: string): void; // said to a screen reader (a polite live region): the offer, and a take ready
}

/** The person's latest whole take, and the extra takes made for it, each by its lasting key. */
interface Chain {
  person: string;
  songKey: string;
  words: string; // its words, style, tempo, key and length: a claim is only for another take of these
  allowed: number | null; // decided once it's heard
  made: number;
  extras: string[]; // every extra take made for it, in order
  unseen: string[]; // those not yet on screen or claimed
  requests: Map<string, string>; // an extra take's request, which a claim names
}

/** The Battery Status API, as Chromium has it (TypeScript's DOM types leave it out). */
interface Battery extends EventTarget {
  charging: boolean;
  level: number;
}

export class BestTakeView {
  private chain: Chain | null = null;
  private running: string | null = null; // the extra take on its way: its request
  private starting = false;
  private calledOff = false; // a press came while an extra take was being asked for
  private noSinging = false;
  private readonly offered = new Set<string>(); // offers counted once each, when first on screen
  private readonly played = new Set<string>();
  private power: Power = { onBattery: false, level: null }; // a computer that doesn't say: as if plugged in

  constructor(private readonly api: MusicApi, private readonly studio: StudioHooks) {
    void this.watchPower();
  }

  /** A whole take of the person's is made (a new song, or Make another take): the extra takes are for it. */
  personsTake(song: Song): void {
    this.chain = { person: takeKey(song), songKey: song.songKey, words: wordsOf(song), allowed: null, made: 0, extras: [], unseen: [], requests: new Map() };
    this.noSinging = false;
  }

  /** A take was heard: the person's starts the extra takes; an extra one may make the panel's offer, then the next starts. */
  heard(song: Song): void {
    const chain = this.chain;
    const key = takeKey(song);
    if (!chain) return;
    if (key === chain.person) {
      chain.allowed ??= extrasAllowed(song, this.power);
      void this.startNext();
      return;
    }
    if (!chain.extras.includes(key)) return;
    const person = this.studio.songByKey(chain.person);
    // The guard's retry was heard to sing (its words came through, if not every line): done.
    if (person && voiceless(person) && !voiceless(song) && (song.heard !== null || song.mostlyUnheard)) chain.allowed = chain.made;
    // A gain of one line over the person's take, once per extra take: counted, never offered (worthOffering).
    const gain = person ? offerFor(person, [song]) : null;
    if (gain && !worthOffering(gain)) void this.api.noteBestTake("small", gain.moreLines);
    this.checkGuardEnd();
    void this.studio.refresh();
    void this.startNext();
  }

  /** The guard's end: the person's take and every extra one without singing, its retries spent: said plainly. */
  private checkGuardEnd(): void {
    const chain = this.chain;
    const person = chain ? this.studio.songByKey(chain.person) : undefined;
    const extras = chain?.extras.map((each) => this.studio.songByKey(each)) ?? [];
    const noSinging = !!chain && !!person && voiceless(person) && chain.made >= GUARD_RETRIES && extras.every((take) => take !== undefined && voiceless(take));
    if (noSinging && !this.noSinging) this.studio.announce(words.bestTake.noSinging);
    this.noSinging = noSinging;
  }

  /** An extra take's progress (the studio's onProgress): true when it was one, which the studio then leaves alone. */
  progress(progress: SongProgress): boolean {
    if (progress.songId !== this.running) return false;
    if (progress.state === "done") {
      this.running = null;
      const key = takeKey(progress.song);
      this.chain?.extras.push(key);
      this.chain?.unseen.push(key);
      this.chain?.requests.set(key, progress.songId);
      // In the take list quietly; a screen reader hears that "Making another take…" has ended.
      void this.studio.refresh().then(() => {
        const take = this.studio.songByKey(key);
        const number = take ? this.studio.takesOf(take).findIndex((each) => each.id === take.id) + 1 : 0;
        if (number > 0) this.studio.announce(words.bestTake.ready(number));
      });
    } else if (progress.state === "cancelled" || progress.state === "failed") {
      this.running = null;
      if (progress.state === "failed") this.checkGuardEnd(); // the guard's last retry failing ends it too
      void this.studio.refresh();
      void this.startNext(); // a failed one doesn't end the rest; a called-off one has no more allowed
    }
    return true;
  }

  /** Whether a song's progress is the extra take on its way: not the person's, so nothing waits on it. */
  isBackground(songId: string): boolean {
    return songId === this.running;
  }

  /** An extra take made and not yet seen: the list and the Trash don't land the person on it. */
  isUnseen(song: Song): boolean {
    return this.chain?.unseen.includes(takeKey(song)) ?? false;
  }

  /** Before any press that makes something: an extra take on its way is called off, and no more are made. */
  beforePress(): void {
    if (this.chain) this.chain.allowed = this.chain.made;
    if (this.starting) this.calledOff = true;
    if (!this.running) return;
    void this.api.cancel(this.running);
    this.running = null;
  }

  /** Make another take, on `song`: a take of its same words already on its way, or made and not yet seen, is the
   * person's at once; false when there's none, and the studio makes one. A take restyled since has other words. */
  claim(song: Song): boolean {
    const chain = this.chain;
    if (!chain || song.songKey !== chain.songKey || wordsOf(song) !== chain.words) return false;
    if (this.running) {
      const requestId = this.running;
      this.running = null;
      this.chain = null; // done, it's a whole take of the person's, with extra takes of its own (personsTake)
      void this.api.claimTake(requestId);
      this.studio.adopt(requestId);
      void this.studio.refresh(); // "Making another take…" goes: it's the person's take now, shown as theirs
      return true;
    }
    // A made take with little singing is never handed over: a fresh take is the better press (review, 2026-11-14).
    const key = chain.unseen.find((each) => {
      const take = this.studio.songByKey(each);
      return take !== undefined && !voiceless(take);
    });
    const take = key === undefined ? undefined : this.studio.songByKey(key);
    if (!key || !take) return false;
    void this.api.claimTake(chain.requests.get(key)!);
    this.countPlayed(key, take);
    this.personsTake(take);
    this.studio.play(take.id);
    if (take.heard) this.heard(take); // heard and sang (a take with little singing was passed over above)
    return true;
  }

  /** The panel shows `song`: an extra take the person is on is seen, and counted played if it had been offered. */
  seen(song: Song): void {
    const chain = this.chain;
    const key = takeKey(song);
    if (!chain || !chain.unseen.includes(key)) return;
    chain.unseen = chain.unseen.filter((each) => each !== key);
    this.countPlayed(key, song);
  }

  /** The panel's line for `song`: another take of the chain that sang enough more than it (a press plays it), the
   * guard giving up, or, while one is made, that it is (or that the guard is trying again); null otherwise. Only for
   * the person's take and its extra ones. */
  panelLine(song: Song): HTMLElement | null {
    const chain = this.chain;
    const key = takeKey(song);
    if (!chain || (key !== chain.person && !chain.extras.includes(key))) return null;
    // Its own Send feedback, the form begun and opened as a problem (the test chat, 2026-12-09: the note sent people to Settings).
    if (this.noSinging) {
      return element("p", { className: "notice best-take" }, `${words.bestTake.noSinging} `,
        button(words.sendFeedback, () => openFeedback(this.api, required<HTMLDialogElement>("#feedback"),
          { kind: "problem", message: words.bestTake.noSingingBegun, withDetails: true })));
    }
    const others = [chain.person, ...chain.extras].filter((each) => each !== key).flatMap((each) => {
      const take = this.studio.songByKey(each);
      return take ? [take] : [];
    });
    const offer = offerFor(song, others);
    const number = offer ? this.studio.takesOf(song).findIndex((take) => take.id === offer.take.id) + 1 : 0;
    if (offer && number > 0) {
      const offeredKey = takeKey(offer.take);
      if (worthOffering(offer)) {
        const sentence = offer.clearer ? words.bestTake.clearer(number) : words.bestTake.offer(number, offer.moreLines, offer.moreChorusStarts);
        if (!this.offered.has(offeredKey)) {
          this.offered.add(offeredKey);
          void this.api.noteBestTake("offered", offer.moreLines);
          this.studio.announce(sentence);
        }
        return element("p", { className: "notice best-take" }, `${sentence} `,
          button(words.bestTake.play(number), () => this.studio.play(offer.take.id)));
      }
    }
    if (!this.running) return null;
    // Said while it's made, so a computer busy with no song in sight is explained; the guard's retry says why.
    const person = this.studio.songByKey(chain.person);
    const retrying = !!person && voiceless(person);
    return element("p", { className: "hint best-take-making", textContent: retrying ? words.bestTake.retrying : words.bestTake.making });
  }

  /** An offered take, played or claimed: counted once, with the lines it sang more. */
  private countPlayed(key: string, take: Song): void {
    if (!this.offered.has(key) || this.played.has(key)) return;
    this.played.add(key);
    const person = this.chain ? this.studio.songByKey(this.chain.person) : undefined;
    const gain = person ? offerFor(person, [take]) : null;
    const gained = gain && !gain.clearer ? gain.moreLines : 0; // over a take with little singing: its lines were never counted
    void this.api.noteBestTake("played", gained);
  }

  private async startNext(): Promise<void> {
    const chain = this.chain;
    if (!chain || this.running || this.starting || chain.allowed === null || chain.made >= chain.allowed || !this.studio.idle()) return;
    const person = this.studio.songByKey(chain.person);
    if (!person) return;
    chain.made += 1;
    this.starting = true;
    this.calledOff = false;
    try {
      const requestId = await this.api.makeExtraTake(person.id);
      // A press, or another take of the person's, came while it was asked for.
      if (this.calledOff || this.chain !== chain) void this.api.cancel(requestId);
      else {
        this.running = requestId;
        void this.studio.refresh(); // "making another take to compare"
      }
    } catch (error) {
      console.error("extra_take_refused", error);
    } finally {
      this.starting = false;
    }
  }

  private async watchPower(): Promise<void> {
    const getBattery = (navigator as Navigator & { getBattery?: () => Promise<Battery> }).getBattery;
    const battery = await getBattery?.call(navigator).catch(() => undefined);
    if (!battery) return;
    const read = () => {
      this.power = { onBattery: !battery.charging, level: battery.level };
    };
    read();
    battery.addEventListener("chargingchange", read);
    battery.addEventListener("levelchange", read);
  }
}

/** A take's words, style, tempo, key and length: two takes with the same are takes of one thing. */
function wordsOf(song: Song): string {
  const { caption, lyrics, bpm, key, time_signature, language } = song.text;
  return JSON.stringify([caption, lyrics, bpm, key, time_signature, language, song.instrumental, song.lengthSeconds]);
}
