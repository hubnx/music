/**
 * Fix this line in the window (the engine's side: engine/music_engine/line_fix.py). On the line beneath a line
 * marked Not sung that the take sings elsewhere (sung-elsewhere.ts › fixableLine: sung elsewhere, and timed):
 * - a Fix this line button;
 * - "Fixing from the song's own singing…" with Cancel while it runs;
 * - then "Line fixed: play it", or "Couldn't fix this line naturally from the song's own singing".
 * The copy gives the same answer every time, so a line gets one press and one answer a take: after a failure the button
 * leaves it. The mark stays at the row's edge throughout, so the row never moves. One fix at a time, as the engine makes
 * one thing at a time.
 */
import { button, element } from "./dom.ts";
import type { MusicApi, Song, SongProgress } from "./shared/app-api.ts";
import { takeKey } from "./takes.ts";
import { words } from "./words.ts";

export class LineFixView {
  private running: { fixId: string; take: string; heardIndex: number } | null = null;
  private readonly answers = new Map<string, Song | null>(); // by take and line: the fixed take, or null for "couldn't"
  private readonly offered = new Set<string>(); // take and line: the button counted as offered once

  /** `slowHearing`: whether this computer loads the recognizer afresh for each hearing, which its wait is mostly. */
  constructor(private readonly api: MusicApi, private readonly changed: (fixed: Song | null) => void,
    private readonly play: (songId: string, from: number) => void, private readonly slowHearing: () => boolean) {}

  /** A fix's progress, or false when it isn't one. */
  onProgress(progress: SongProgress): boolean {
    const running = this.running;
    if (!running || progress.songId !== running.fixId) return false;
    this.running = null;
    const fixed = progress.state === "line-fixed" ? progress.song : null;
    // Canceled, it's the person's to ask again; failed (the engine's, not the copy's), it may be asked again too.
    if (progress.state === "line-fixed" || progress.state === "line-not-fixed") this.answers.set(`${running.take} ${running.heardIndex}`, fixed);
    this.changed(fixed);
    return true;
  }

  /** Whether a take's line has had its one answer (fixed, or not: this session's, or kept with the take), so it no longer
   * offers the button. */
  answered(take: Song, heardIndex: number): boolean {
    return this.answers.has(`${takeKey(take)} ${heardIndex}`) || take.notFixedLines.includes(heardIndex);
  }

  /** The line beneath a line marked Not sung that the take sings elsewhere: its button, its progress, or its answer.
   * `from`: where to play the fixed take from. */
  under(take: Song, heardIndex: number, from: number, busy: boolean): HTMLElement {
    const key = `${takeKey(take)} ${heardIndex}`;
    const running = this.running;
    if (running && running.take === takeKey(take) && running.heardIndex === heardIndex) {
      return element("span", { className: "line-fix", attributes: { role: "status" } },
        element("span", { className: "line-fix-note", textContent: this.slowHearing() ? words.lineFix.fixingSlow : words.lineFix.fixing }),
        button(words.cancel, () => void this.api.cancel(running.fixId), "quiet"));
    }
    if (this.answers.has(key) || take.notFixedLines.includes(heardIndex)) {
      const fixed = this.answers.get(key) ?? null;
      return fixed
        ? element("span", { className: "line-fix" }, button(words.lineFix.fixed, () => this.play(fixed.id, Math.max(0, from - 1)), "quiet"))
        : element("span", { className: "line-fix" }, element("span", { className: "line-fix-note", textContent: words.lineFix.notFixed }));
    }
    if (!this.offered.has(key)) {
      this.offered.add(key);
      void this.api.noteLineFix("offered");
    }
    return element("span", { className: "line-fix" }, element("button", {
      type: "button", className: "quiet", textContent: words.lineFix.button, disabled: busy || this.running !== null,
      onclick: () => void this.start(take, heardIndex),
    }));
  }

  private async start(take: Song, heardIndex: number): Promise<void> {
    void this.api.noteLineFix("asked");
    try {
      this.running = { fixId: await this.api.fixLine(take.id, heardIndex), take: takeKey(take), heardIndex };
    } catch (error) {
      console.error("line_fix_failed", error);
      this.answers.set(`${takeKey(take)} ${heardIndex}`, null);
    }
    this.changed(null);
  }
}
