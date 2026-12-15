/**
 * Send to your phone's server, following its security design point by point:
 * a page on the home network that a phone opens through the code's one-time key, with the songs, their lyrics,
 * playback, and the MP3 or the video to save.
 * - It listens on one private address only while sharing.
 * - Every request needs the cookie the key gave, sent from the phone that spent it; anything else is a plain 404, and
 *   too many of those close it.
 * - No path comes from the phone: songs are looked up by id in the library's list.
 * No Electron here, so the tests run in plain Node.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, realpath } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { APP_NAME, type PhoneEnd, type PhoneFileKind, type PhoneSong, type PhoneState, type Song } from "../src/shared/app-api.ts";
import { PHONE_WORDS } from "../src/shared/phone-words.ts";
import { errorName, logError } from "./app-log.ts";
import { fileNameFor } from "./library.ts";
import { byteRange, songAnswer } from "./song-response.ts";

/** How long sharing stays open with nothing asked of it, how long before the window says no phone has come, and how
 * many refused requests close it (the design's numbers). */
export const PHONE_TIMING = { idleMs: 10 * 60_000, waitMs: 60_000 } as const;
const MOST_REFUSALS = 30;
// How long a file being made keeps sharing open without a request: longer than a 10-minute song's video on a slow
// computer, so only a window that never answers (hung) lets the idle close come.
const LONGEST_JOB_MS = 30 * 60_000;
// Files made for a phone stay in memory for the session, never on disk; past this the oldest go.
const MOST_KEPT_BYTES = 200 * 1024 ** 2;
const COOKIE = "songbrew";
const KEY_BYTES = 16; // 128 bits, as base64url: 22 characters
const COOKIE_BYTES = 32;
// Requests that never finish arriving never reach the refusal count: these cap them (review, 2026-11-17: 501 held open).
// A phone opens a handful of connections; a few phones, a few dozen.
const LIMITS = { headersMs: 10_000, requestMs: 30_000, connections: 64 } as const;
// How long the songs read from the library serve the requests after (a range request, a poll each second), so each
// isn't another read of every song's record.
const SONGS_FRESH_MS = 3000;

const PAGE_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2",
};
const FILE_TYPES: Record<PhoneFileKind, { type: string; extension: string }> = {
  mp3: { type: "audio/mpeg", extension: "mp3" },
  video: { type: "video/mp4", extension: "mp4" },
};
// On every answer: the page loads only its own files, nothing frames it, guesses types, sends a referrer or keeps a copy.
const HEADERS = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
} as const;

/** The phone's page: its HTML and the files it loads, by the path the page asks for (phonePage reads them). */
export interface PageFiles {
  index: string;
  assets: Map<string, string>;
  /** The page's own stylesheet, one of `assets`: also served without a cookie, for the page of a used code (usedPage). */
  stylesheet: string;
}

export interface PhoneServerOptions {
  address: string;
  songs: () => Promise<Song[]>;
  songFile: (songId: string) => string;
  folder: () => string;
  page: PageFiles;
  /** Made by the window, as Save as MP3 and Save as video make them. */
  makeFile: (songId: string, kind: PhoneFileKind, progress: (fraction: number) => void) => Promise<Uint8Array>;
  onChange: (state: PhoneState) => void;
  onCount: (event: "connected" | "played" | "saved" | "noPhone") => void;
  timing?: { idleMs: number; waitMs: number };
}

interface Job {
  id: string;
  songId: string;
  kind: PhoneFileKind;
  title: string;
  state: "waiting" | "making" | "ready" | "failed";
  fraction: number;
  bytes: Uint8Array | null;
  saved: boolean;
  failureSaid: boolean; // the phone was told it failed
  startedAt: number;
}

/** One session of sharing: started by start(), over for good at stop(). */
export class PhoneServer {
  private server: Server | null = null;
  private host = "";
  private key: { value: string; songId: string | null } | null = null;
  private readonly spentKeys: string[] = [];
  private readonly sessions: { cookie: string; phone: string; first: string | null }[] = [];
  private readonly played = new Set<string>();
  private readonly jobs = new Map<string, Job>();
  private queue: Promise<unknown> = Promise.resolve();
  private songsRead: { at: number; songs: Promise<Song[]> } | null = null;
  private refusals = 0;
  private waitedLong = false;
  private everWaitedLong = false;
  private idleTimer: NodeJS.Timeout | null = null;
  private waitTimer: NodeJS.Timeout | null = null;
  private readonly timing: { idleMs: number; waitMs: number };

  constructor(private readonly options: PhoneServerOptions) {
    this.timing = options.timing ?? PHONE_TIMING;
  }

  /** Listens on the address, on a port the system picks, with a first code whose phone opens on `songId`. */
  async start(songId: string | null): Promise<PhoneState> {
    const server = createServer((request, response) => {
      this.answer(request, response).catch((error: unknown) => {
        logError("phone_request_failed", errorName(error));
        if (response.headersSent) response.destroy();
        else this.send(response, 500, "text/plain; charset=utf-8", "");
      });
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen({ port: 0, host: this.options.address }, () => {
        server.off("error", reject);
        resolve();
      });
    });
    server.headersTimeout = LIMITS.headersMs;
    server.requestTimeout = LIMITS.requestMs;
    server.maxConnections = LIMITS.connections;
    server.on("error", (error) => {
      logError("phone_server_failed", errorName(error));
      this.stop("failed");
    });
    this.server = server;
    this.host = `${this.options.address}:${(server.address() as AddressInfo).port}`;
    return this.anotherKey(songId);
  }

  /** A new code (the last one, if unspent, stops working), for one more phone. */
  anotherKey(songId: string | null): PhoneState {
    if (!this.server) throw new Error("phone_server_not_open");
    if (this.key) this.spentKeys.push(this.key.value); // replaced unspent: whoever scanned it is told to scan the new one
    this.key = { value: randomBytes(KEY_BYTES).toString("base64url"), songId };
    this.waitedLong = false;
    if (this.waitTimer) clearTimeout(this.waitTimer);
    this.waitTimer = setTimeout(() => {
      this.waitedLong = true;
      this.everWaitedLong = true;
      this.changed();
    }, this.timing.waitMs);
    this.waitTimer.unref();
    this.touch();
    this.changed();
    return this.state();
  }

  state(): PhoneState {
    if (!this.server) return { state: "off", ended: null };
    return { state: "open", address: this.options.address, url: this.key ? `http://${this.host}/k/${this.key.value}` : null,
      phones: this.sessions.length, waitedLong: this.waitedLong };
  }

  /** Closes it and every connection: anything a phone was sent stays where it was saved, nothing more can come. */
  stop(ended: PhoneEnd): void {
    const server = this.server;
    if (!server) return;
    this.server = null;
    for (const timer of [this.idleTimer, this.waitTimer]) if (timer) clearTimeout(timer);
    server.close();
    server.closeAllConnections();
    this.jobs.clear();
    if (this.sessions.length === 0 && this.everWaitedLong) this.options.onCount("noPhone");
    this.options.onChange({ state: "off", ended });
  }

  private changed(): void {
    this.options.onChange(this.state());
  }

  /** Something was asked of it: the idle close starts again. A file being made counts as use. */
  private touch(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      const busy = [...this.jobs.values()].some((job) => (job.state === "waiting" || job.state === "making") && Date.now() - job.startedAt < LONGEST_JOB_MS);
      if (busy) this.touch();
      else this.stop("idle");
    }, this.timing.idleMs);
    this.idleTimer.unref();
  }

  private async answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    // The Host check is what stops DNS rebinding: a page whose name was pointed at this address sends its own name.
    if ((request.method !== "GET" && request.method !== "HEAD") || request.headers.host !== this.host) return this.refuse(response);
    let where: string;
    try {
      where = new URL(request.url ?? "/", "http://phone.invalid").pathname; // only the path is read
    } catch {
      return this.refuse(response);
    }
    const key = /^\/k\/([A-Za-z0-9_-]{22})$/.exec(where)?.[1];
    if (key) return this.spend(key, request, response);
    // The page's look, as the open-source build makes it, so the page of a used code isn't bare (2026-12-14: a test run
    // saw it in a serif type with no logo). Its hashed name is shown only on that page; every other file still
    // needs the cookie.
    if (where === this.options.page.stylesheet) {
      const style = this.options.page.assets.get(where);
      if (style) return this.sendFile(response, style, request.method === "HEAD");
    }
    const session = this.sessionOf(request);
    if (!session) return this.refuse(response);
    this.touch();
    if (where === "/") return this.sendFile(response, this.options.page.index, request.method === "HEAD");
    const asset = this.options.page.assets.get(where);
    if (asset) return this.sendFile(response, asset, request.method === "HEAD");
    if (where === "/api/songs") return this.sendJson(response, { songs: (await this.songs()).map(phoneSong), first: session.first });
    const song = /^\/songs\/([^/]+)\/(audio|mp3|video)$/.exec(where);
    if (song) return this.songRoute(request, response, song[1]!, song[2] as "audio" | PhoneFileKind);
    const file = /^\/files\/([A-Za-z0-9_-]{22})$/.exec(where)?.[1];
    const job = file ? this.jobs.get(file) : undefined;
    if (job?.state === "ready" && job.bytes) return this.sendJobFile(request, response, job, job.bytes);
    return this.send(response, 404, "text/plain; charset=utf-8", "");
  }

  /** The code's key: spent at its first use, which gets a cookie for this phone alone and goes to the page, taking
   * the key out of the address bar and history. Scanned again by the phone already in, it goes to the page. */
  private spend(key: string, request: IncomingMessage, response: ServerResponse): void {
    if (this.sessionOf(request)) return this.redirect(response, "/", null);
    if (this.key && same(key, this.key.value)) {
      const cookie = randomBytes(COOKIE_BYTES).toString("base64url");
      this.sessions.push({ cookie, phone: phoneAddress(request), first: this.key.songId });
      this.spentKeys.push(this.key.value);
      this.key = null;
      if (this.waitTimer) clearTimeout(this.waitTimer);
      this.waitedLong = false;
      this.options.onCount("connected");
      this.touch();
      this.changed();
      return this.redirect(response, "/", `${COOKIE}=${cookie}; HttpOnly; SameSite=Strict; Path=/`);
    }
    // A code already used: whoever holds it saw it, so it may say so (a camera that opened the link first, a
    // second phone), and what to do.
    if (this.spentKeys.some((spent) => same(key, spent))) return this.usedPage(response);
    return this.refuse(response);
  }

  private sessionOf(request: IncomingMessage): { first: string | null } | undefined {
    const cookie = (request.headers.cookie ?? "").split(";").map((part) => part.trim())
      .find((part) => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    if (!cookie) return undefined;
    const phone = phoneAddress(request);
    return this.sessions.find((session) => same(cookie, session.cookie) && session.phone === phone);
  }

  /** The same plain 404 for every refusal, whatever was asked, so it says nothing of what's here. */
  private refuse(response: ServerResponse): void {
    this.refusals += 1;
    this.send(response, 404, "text/plain; charset=utf-8", "");
    if (this.refusals >= MOST_REFUSALS) {
      logError("phone_refused_too_often", String(this.refusals));
      this.stop("refused");
    }
  }

  private async songRoute(request: IncomingMessage, response: ServerResponse, encodedId: string, what: "audio" | PhoneFileKind): Promise<void> {
    let songId: string;
    try {
      songId = decodeURIComponent(encodedId);
    } catch {
      return this.send(response, 404, "text/plain; charset=utf-8", "");
    }
    const song = (await this.songs()).find((one) => one.id === songId);
    if (!song) return this.send(response, 404, "text/plain; charset=utf-8", "");
    if (what === "audio") {
      const file = await this.insideFolder(this.options.songFile(song.id));
      if (!file) return this.send(response, 404, "text/plain; charset=utf-8", "");
      if (!this.played.has(song.id)) {
        this.played.add(song.id);
        this.options.onCount("played");
      }
      const answer = await songAnswer(file, typeof request.headers.range === "string" ? request.headers.range : null);
      response.writeHead(answer.status, { ...HEADERS, ...answer.headers });
      if (request.method === "HEAD" || !answer.part) {
        response.end();
        return;
      }
      // pipeline closes the file when the phone stops listening partway (every seek does) and catches a read that
      // fails partway (a drive gone): piped, the file stayed open and the error went uncaught (review, 2026-11-17).
      await pipeline(createReadStream(file, answer.part), response).catch((error: unknown) => {
        if ((error as NodeJS.ErrnoException).code !== "ERR_STREAM_PREMATURE_CLOSE") logError("phone_audio_failed", errorName(error));
        response.destroy();
      });
      return;
    }
    // A file to save: started once (asked again, it says how far along it is), one at a time, in the window. A
    // failure is said once, so the phone stops asking (it retried every second, forever: review, 2026-11-17); asked
    // after that, by a press, it's tried afresh.
    const last = [...this.jobs.values()].findLast((one) => one.songId === song.id && one.kind === what);
    const job = last && !(last.state === "failed" && last.failureSaid) ? last : this.startJob(song, what);
    if (job.state === "failed") job.failureSaid = true;
    return this.sendJson(response, { job: job.id, state: job.state, percent: Math.round(job.fraction * 100), bytes: job.bytes?.length ?? null });
  }

  /** The library's songs, read at most once every few seconds however many requests ask. */
  private songs(): Promise<Song[]> {
    if (!this.songsRead || Date.now() - this.songsRead.at > SONGS_FRESH_MS) this.songsRead = { at: Date.now(), songs: this.options.songs() };
    const read = this.songsRead;
    read.songs.catch(() => {
      if (this.songsRead === read) this.songsRead = null; // a failed read isn't kept
    });
    return read.songs;
  }

  private startJob(song: Song, kind: PhoneFileKind): Job {
    const job: Job = { id: randomBytes(KEY_BYTES).toString("base64url"), songId: song.id, kind, title: song.title, state: "waiting", fraction: 0, bytes: null, saved: false, failureSaid: false, startedAt: Date.now() };
    this.jobs.set(job.id, job);
    this.queue = this.queue.then(async () => {
      if (!this.server || !this.jobs.has(job.id)) return;
      job.state = "making";
      try {
        job.bytes = await this.options.makeFile(song.id, kind, (fraction) => {
          job.fraction = Math.min(1, Math.max(0, fraction));
        });
        job.state = "ready";
        job.fraction = 1;
        this.keepWithinMemory();
      } catch (error) {
        logError("phone_file_failed", kind, errorName(error));
        job.state = "failed";
      }
    });
    return job;
  }

  private keepWithinMemory(): void {
    const ready = [...this.jobs.values()].filter((job) => job.bytes);
    let kept = ready.reduce((sum, job) => sum + job.bytes!.length, 0);
    for (const job of ready.slice(0, -1)) { // the oldest first, never the one just made
      if (kept <= MOST_KEPT_BYTES) break;
      kept -= job.bytes!.length;
      this.jobs.delete(job.id);
    }
  }

  /** The song's file, if it's truly inside the songs folder once links are followed. */
  private async insideFolder(file: string): Promise<string | null> {
    try {
      const [real, folder] = await Promise.all([realpath(file), realpath(this.options.folder())]);
      return real.startsWith(folder + path.sep) ? real : null;
    } catch {
      return null;
    }
  }

  private sendJobFile(request: IncomingMessage, response: ServerResponse, job: Job, bytes: Uint8Array): void {
    const { type, extension } = FILE_TYPES[job.kind];
    const name = `${fileNameFor(job.title)}.${extension}`;
    const plain = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
    const headers = { ...HEADERS, "Content-Type": type, "Accept-Ranges": "bytes",
      "Content-Disposition": `attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(name)}` };
    if (!job.saved && request.method === "GET") {
      job.saved = true;
      this.options.onCount("saved");
    }
    const asked = typeof request.headers.range === "string" ? byteRange(request.headers.range, bytes.length) : null;
    if (asked === "unsatisfiable") {
      response.writeHead(416, { ...headers, "Content-Range": `bytes */${bytes.length}` });
      response.end();
      return;
    }
    const part = asked ?? { start: 0, end: bytes.length - 1 };
    response.writeHead(asked ? 206 : 200, { ...headers, "Content-Length": String(part.end - part.start + 1),
      ...(asked ? { "Content-Range": `bytes ${part.start}-${part.end}/${bytes.length}` } : {}) });
    response.end(request.method === "HEAD" ? undefined : Buffer.from(bytes.buffer, bytes.byteOffset + part.start, part.end - part.start + 1));
  }

  private async sendFile(response: ServerResponse, file: string, headOnly: boolean): Promise<void> {
    const body = await readFile(file);
    response.writeHead(200, { ...HEADERS, "Content-Type": PAGE_TYPES[path.extname(file)] ?? "application/octet-stream", "Content-Length": String(body.length) });
    response.end(headOnly ? undefined : body);
  }

  private sendJson(response: ServerResponse, value: unknown): void {
    this.send(response, 200, "application/json; charset=utf-8", JSON.stringify(value));
  }

  private send(response: ServerResponse, status: number, type: string, body: string): void {
    response.writeHead(status, { ...HEADERS, "Content-Type": type, "Content-Length": String(Buffer.byteLength(body)) });
    response.end(body);
  }

  private redirect(response: ServerResponse, location: string, cookie: string | null): void {
    response.writeHead(303, { ...HEADERS, Location: location, ...(cookie ? { "Set-Cookie": cookie } : {}), "Content-Length": "0" });
    response.end();
  }

  /** Built as the phone page's closed view looks (src/phone/phone.ts › showClosed), on the page's own stylesheet. */
  private usedPage(response: ServerResponse): void {
    const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`
      + `<meta name="color-scheme" content="light dark"><title>${escapeHtml(PHONE_WORDS.pageTitle)}</title>`
      + `<link rel="stylesheet" href="${escapeHtml(this.options.page.stylesheet)}"></head>`
      + `<body><header class="brand"><span class="brand-mark" aria-hidden="true"></span><span>${escapeHtml(APP_NAME)}</span></header>`
      + `<main><h1>${escapeHtml(PHONE_WORDS.usedHeading)}</h1><p class="notice" role="alert">${escapeHtml(PHONE_WORDS.used)}</p></main></body></html>`;
    this.send(response, 410, "text/html; charset=utf-8", page);
  }
}

/** The phone's page from the window's build: its HTML and the files Vite's manifest says it loads, and no others. */
export async function phonePage(renderer: string): Promise<PageFiles> {
  const manifest = JSON.parse(await readFile(path.join(renderer, PHONE_MANIFEST), "utf8")) as Record<string, { file: string; css?: string[]; assets?: string[]; imports?: string[] }>;
  const files = new Set<string>();
  const seen = new Set<string>();
  const visit = (key: string) => {
    const chunk = manifest[key];
    if (!chunk || seen.has(key)) return;
    seen.add(key);
    for (const file of [chunk.file, ...(chunk.css ?? []), ...(chunk.assets ?? [])]) files.add(file);
    for (const imported of chunk.imports ?? []) visit(imported);
  };
  visit(PHONE_ENTRY);
  if (!seen.has(PHONE_ENTRY)) throw new Error("phone_page_missing");
  const style = manifest[PHONE_ENTRY]?.css?.[0];
  if (!style) throw new Error("phone_style_missing");
  return { index: path.join(renderer, PHONE_ENTRY), assets: new Map([...files].map((file) => [`/${file}`, path.join(renderer, file)])), stylesheet: `/${style}` };
}

/** Where the window's build (vite.config.ts) puts the phone's page and the manifest naming its files. */
export const PHONE_ENTRY = "phone/index.html";
export const PHONE_MANIFEST = "phone-manifest.json";

/** A take as the phone gets it (PhoneSong): what it shows and plays. */
export function phoneSong(song: Song): PhoneSong {
  return { id: song.id, title: song.title, lengthSeconds: song.lengthSeconds, madeAt: song.madeAt, instrumental: song.instrumental,
    lines: song.lines, heard: song.heard, songKey: song.songKey, kept: song.kept, lyrics: song.text.lyrics };
}

function phoneAddress(request: IncomingMessage): string {
  return (request.socket.remoteAddress ?? "").replace(/^::ffff:/, "");
}

/** Compared in constant time, so the time an answer takes says nothing of how much of a key was right. */
function same(given: string, kept: string): boolean {
  const one = Buffer.from(given);
  const other = Buffer.from(kept);
  return one.length === other.length && timingSafeEqual(one, other);
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}
