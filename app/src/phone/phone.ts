/**
 * Send to your phone's page, opened on the phone from the app's code:
 * the songs, newest first, one row per song (its kept take, else its newest); a song plays with its lyrics lit as the
 * window lights them, and its MP3 or lyric video is made on the computer and saved here. When the computer stops
 * sharing, the next thing asked of it fails, and the page says so plainly.
 */
import icon from "../../../brand/favicon.svg?url"; // the one source of the icon (render-icons.ts)
import { element, required } from "../dom.ts";
import { songLength, shortDate } from "../format.ts";
import { heardSkipped, lineAt, timeLyrics, whenSung } from "../lyric-lines.ts";
import { APP_NAME, type PhoneFileKind, type PhoneSong } from "../shared/app-api.ts";
import { PHONE_WORDS as words } from "../shared/phone-words.ts";
import { groupTakes } from "../takes.ts";

interface FileStatus {
  job: string;
  state: "waiting" | "making" | "ready" | "failed";
  percent: number;
  bytes: number | null;
}

const screen = required<HTMLElement>("#phone");
document.title = words.pageTitle;
// Its name and icon at the top, as every page of ours starts: opened from a code, it says whose it is.
required<HTMLImageElement>("#brand-icon").src = icon;
required("#brand-name").textContent = APP_NAME;
let songs: PhoneSong[] = [];
let stopPlaying: (() => void) | null = null;
let shut = false;

// A phone back from sleep can ask before its Wi-Fi has reconnected (review, 2026-11-17): a request that doesn't get
// through is tried again for a while before the page says sharing stopped. A 404 is the computer's own answer that
// this phone is no longer let in, so it's said at once.
const TRIES = 5;
const TRY_AGAIN_MS = 2000;

/** What the computer answers, or null once it no longer does (sharing stopped): the page then says so. */
async function asked<Answer>(where: string): Promise<Answer | null> {
  for (let attempt = 1; attempt <= TRIES; attempt++) {
    try {
      const response = await fetch(where, { credentials: "same-origin", cache: "no-store" });
      if (response.ok) return (await response.json()) as Answer;
      if (response.status === 404) break;
    } catch (error) {
      console.error("phone_request_failed", error);
    }
    if (attempt < TRIES) await new Promise((resolve) => setTimeout(resolve, TRY_AGAIN_MS));
  }
  showClosed();
  return null;
}

function showClosed(): void {
  if (shut) return;
  shut = true;
  stopPlaying?.();
  screen.replaceChildren(element("h1", { textContent: words.heading }), element("p", { className: "notice", attributes: { role: "alert" }, textContent: words.closed }));
}

function songPath(song: PhoneSong, what: "audio" | PhoneFileKind): string {
  return `/songs/${encodeURIComponent(song.id)}/${what}`;
}

/** The list or a song, as the address's #song says, so the phone's Back goes from a song to the list. */
function render(): void {
  if (shut) return;
  stopPlaying?.();
  stopPlaying = null;
  const id = decodeURIComponent(location.hash.slice(1));
  const song = id ? songs.find((one) => one.id === id) : undefined;
  if (song) showSong(song);
  else showList();
  window.scrollTo(0, 0);
}

function showList(): void {
  const groups = groupTakes(songs);
  screen.replaceChildren(
    element("h1", { textContent: words.heading }),
    element("p", { className: "hint", textContent: words.from }),
    groups.length
      ? element("ul", { className: "song-list" }, ...groups.map(({ shown }) => element("li", {},
        element("a", { className: "song-row", href: `#${encodeURIComponent(shown.id)}` },
          element("span", { className: "song-title", textContent: shown.title }),
          element("span", { className: "song-meta", textContent: `${songLength(shown.lengthSeconds)} · ${shortDate(shown.madeAt)}` })))))
      : element("p", { textContent: words.empty }));
}

function showSong(song: PhoneSong): void {
  const audio = element("audio", { controls: true, preload: "metadata", src: songPath(song, "audio") });
  audio.addEventListener("error", () => void asked("/api/songs")); // stopped sharing, most likely: the page says so
  const rows = timeLyrics(song.lyrics, song.lines, song.heard);
  const sung = whenSung(rows);
  const times = sung.map((one) => one.time);
  const lines = rows.map((row) => {
    if (row.part) return element("p", { className: "lyrics-part", textContent: row.text });
    const skipped = row.heard !== null && heardSkipped(row.heard);
    const first = sung.find((one) => rows[one.row] === row);
    const text = first
      ? element("button", { type: "button", className: "lyrics-line timed", textContent: row.text, onclick: () => {
        audio.currentTime = first.time.start;
        void audio.play();
      } })
      : element("span", { className: "lyrics-line", textContent: row.text || "\u00a0" });
    return element("p", { className: `lyrics-row${skipped ? " not-sung" : ""}` }, text, skipped ? element("span", { className: "line-mark", textContent: words.notSung }) : null);
  });
  // The line being sung lit, as the window lights it (lyric-lines.ts › lineAt), kept in view as the song goes on.
  let lit = -1;
  let frame = 0;
  const light = () => {
    const now = lineAt(times, audio.currentTime);
    const row = now >= 0 ? sung[now]!.row : -1;
    if (row !== lit) {
      lines[lit]?.classList.remove("now-sung");
      lines[row]?.classList.add("now-sung");
      lit = row;
      lines[row]?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
    if (!audio.paused) frame = requestAnimationFrame(light);
  };
  audio.addEventListener("play", () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(light);
  });
  audio.addEventListener("seeked", light);
  stopPlaying = () => {
    cancelAnimationFrame(frame);
    audio.pause();
    audio.removeAttribute("src");
  };
  screen.replaceChildren(
    element("a", { className: "back", href: "#", textContent: `‹ ${words.allSongs}` }),
    element("h1", { textContent: song.title }),
    element("p", { className: "hint", textContent: `${songLength(song.lengthSeconds)} · ${shortDate(song.madeAt)}` }),
    audio,
    saves(song),
    song.instrumental || !song.lyrics.trim()
      ? element("p", { className: "hint", textContent: words.instrumental })
      : element("div", { className: "lyrics" }, ...lines));
}

/** The MP3 and the video side by side, each a box that keeps its place and size as it goes from its button to its
 * progress to its Save link, with its line under it; where saved files go, once, under both. */
function saves(song: PhoneSong): HTMLElement {
  const where = element("p", { className: "hint where-saved", textContent: words.whereSaved, hidden: true });
  const mp3 = saveControl(song, "mp3", () => { where.hidden = false; });
  const video = saveControl(song, "video", () => { where.hidden = false; });
  return element("div", { className: "saves" }, mp3.control, video.control, mp3.said, video.said, where);
}

/** Get the MP3 or Make the video: made on the computer, its progress in its own button, then a link to save it, a
 * press of its own (a phone saves a file only from a press). */
function saveControl(song: PhoneSong, kind: PhoneFileKind, ready: () => void): { control: HTMLElement; said: HTMLElement } {
  const said = element("p", { className: `hint save-said save-said-${kind}`, attributes: { "aria-live": "polite" } });
  const start = element("button", { type: "button", className: `save-${kind}`, textContent: kind === "mp3" ? words.getMp3 : words.makeVideo, onclick: () => void follow() });
  async function follow(): Promise<void> {
    if (!said.isConnected) return; // the person left the song: stop asking (its file is still made, for when they're back)
    start.disabled = true;
    const status = await asked<FileStatus>(songPath(song, kind));
    if (!status) return;
    if (status.state === "failed") {
      start.disabled = false;
      start.textContent = kind === "mp3" ? words.getMp3 : words.makeVideo;
      said.textContent = words.failed;
      return;
    }
    if (status.state === "ready" && status.bytes !== null) {
      start.replaceWith(element("a", { className: `button primary save-${kind}`, href: `/files/${status.job}`, attributes: { download: "" },
        textContent: kind === "mp3" ? words.saveMp3 : words.saveVideo }));
      said.textContent = words.size(status.bytes);
      ready();
      return;
    }
    start.textContent = kind === "mp3" ? words.makingMp3 : words.makingVideo(status.percent);
    said.textContent = kind === "video" ? words.videoTakes : "";
    setTimeout(() => void follow(), 1000);
  }
  return { control: start, said };
}

window.addEventListener("hashchange", render);
// Back from another app after a while: if the computer stopped sharing meanwhile, say so now, not at the next press.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && !shut) void asked("/api/songs");
});

screen.replaceChildren(element("p", { className: "hint", textContent: words.loading }));
const opened = await asked<{ songs: PhoneSong[]; first: string | null }>("/api/songs");
if (opened) {
  songs = opened.songs;
  // The song the code was for, with the list one Back away; once only, so a reload on the list stays there (an
  // address ending in "#" has no hash to tell them apart, the history's state does).
  if (opened.first && !location.hash && history.state === null && songs.some((one) => one.id === opened.first)) {
    history.replaceState({ list: true }, "", "#");
    history.pushState({ song: true }, "", `#${encodeURIComponent(opened.first)}`);
  }
  render();
}
