// Send to your phone's server against its security design (electron/phone-server.ts): each test names the rule it
// guards.
import { readdirSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { networkInterfaces, tmpdir, type NetworkInterfaceInfo } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { phoneNetworks, privateAddress } from "../electron/phone-networks.ts";
import { PhoneServer, type PhoneServerOptions } from "../electron/phone-server.ts";
import type { PhoneState, Song } from "../src/shared/app-api.ts";

describe("where a phone can reach this computer", () => {
  const address = (value: string, family: "IPv4" | "IPv6" = "IPv4"): NetworkInterfaceInfo => family === "IPv4"
    ? { address: value, family, internal: false, netmask: "255.255.255.0", mac: "", cidr: null }
    : { address: value, family, internal: false, netmask: "", mac: "", cidr: null, scopeid: 0 };

  it("offers private addresses only, Wi-Fi first, never a container's, a virtual machine's or a VPN's", () => {
    const found = phoneNetworks({
      lo0: [{ ...address("127.0.0.1"), internal: true }],
      en7: [address("10.0.0.20")],
      en0: [address("192.168.1.20"), address("fe80::1", "IPv6")],
      docker0: [address("172.17.0.1")],
      "vEthernet (WSL)": [address("172.29.16.1")],
      utun4: [address("10.8.0.2")],
      tailscale0: [address("100.101.1.2")],
      en9: [address("203.0.113.9")], // a public address: no phone at home joins it
    });
    expect(found.networks).toEqual([{ name: "en0", address: "192.168.1.20" }, { name: "en7", address: "10.0.0.20" }]);
    expect(found.vpn).toBe(true);
  });

  it("offers one address per network: two adapters on the same network are one choice", () => {
    expect(phoneNetworks({ en0: [address("192.168.0.188")], en2: [address("192.168.0.190")], en5: [address("10.0.0.4")] }).networks)
      .toEqual([{ name: "en0", address: "192.168.0.188" }, { name: "en5", address: "10.0.0.4" }]);
  });

  it("keeps networks a phone can join under names that look like others: Windows' hotspot, Hyper-V's external switch", () => {
    expect(phoneNetworks({ "Local Area Connection* 10": [address("192.168.137.1")], "vEthernet (External Switch)": [address("10.0.0.7")],
      "vEthernet (Default Switch)": [address("172.20.0.1")], "vEthernet (WSL (Hyper-V firewall))": [address("172.21.0.1")], lo: [address("10.9.9.9")] }).networks)
      .toEqual([{ name: "Local Area Connection* 10", address: "192.168.137.1" }, { name: "vEthernet (External Switch)", address: "10.0.0.7" }]);
  });

  it("doesn't take macOS's idle tunnels, with only a link-local address, for a VPN", () => {
    expect(phoneNetworks({ utun0: [address("fe80::abcd", "IPv6")], en0: [address("192.168.1.20")] }).vpn).toBe(false);
  });

  it("finds none when this computer isn't on a home network", () => {
    expect(phoneNetworks({ en0: [address("169.254.10.2")] }).networks).toEqual([]);
  });

  it.each([["10.1.2.3", true], ["172.16.0.1", true], ["172.31.255.1", true], ["192.168.0.5", true], ["172.32.0.1", false],
    ["100.64.0.1", false], ["169.254.1.1", false], ["8.8.8.8", false], ["192.168.1", false], ["192.168.1.999", false]])("calls %s private: %s", (value, expected) => {
    expect(privateAddress(value)).toBe(expected);
  });
});

interface Answer {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

function ask(url: string, options: { host?: string; cookie?: string; method?: string; range?: string; from?: string } = {}): Promise<Answer> {
  const address = new URL(url);
  return new Promise((resolve, reject) => {
    const sent = request({ host: address.hostname, port: address.port, path: url.slice(url.indexOf("/", 8)), method: options.method ?? "GET",
      localAddress: options.from, headers: { host: options.host ?? address.host, ...(options.cookie ? { cookie: options.cookie } : {}), ...(options.range ? { range: options.range } : {}) } }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks).toString("latin1") }));
    });
    sent.on("error", reject);
    sent.end();
  });
}

function songOf(id: string): Song {
  return { id, title: id, idea: "an idea", instrumental: false, text: { caption: "", lyrics: "[Verse]\nOn the open road", bpm: 120, key: "C major", time_signature: "4", language: "en", length_seconds: 60 },
    lengthSeconds: 60, seed: 1, madeAt: "2026-11-17T10:00:00.000Z", secondsToMake: 30, lines: [{ text: "On the open road", start: 5, end: 8 }],
    songKey: `key-${id}`, kept: false, lengthRaisedFrom: null, linesBeyondLength: 0, heard: null, mostlyUnheard: false, littleSinging: false, madeFrom: null, notFixedLines: [] };
}

/** Another address of this computer to send from, to stand in for a second device: on Linux the whole of 127/8 is
 * this computer; elsewhere a network address of its own, if it has one. */
function anotherAddress(): string | null {
  if (process.platform === "linux") return "127.0.0.2";
  return Object.values(networkInterfaces()).flat().find((one) => one?.family === "IPv4" && !one.internal)?.address ?? null;
}

describe("Send to your phone's server", () => {
  let folder: string;
  let outside: string;
  let server: PhoneServer;
  let states: PhoneState[];
  let counts: string[];
  let made: { songId: string; kind: string }[];
  let finishFile: ((bytes: Uint8Array) => void) | null;

  async function open(change: Partial<PhoneServerOptions> = {}, songId: string | null = null): Promise<string> {
    server = new PhoneServer({
      address: "127.0.0.1",
      songs: async () => [songOf("Night drive"), songOf("Linked")],
      songFile: (songId) => path.join(folder, `${songId}.flac`),
      folder: () => folder,
      page: { index: path.join(folder, "page", "index.html"), stylesheet: "/assets/phone.css",
        assets: new Map([["/assets/phone.js", path.join(folder, "page", "phone.js")], ["/assets/phone.css", path.join(folder, "page", "phone.css")]]) },
      makeFile: (songId, kind, progress) => {
        made.push({ songId, kind });
        progress(0.5);
        return new Promise((resolve) => { finishFile = resolve; });
      },
      onChange: (state) => states.push(state),
      onCount: (event) => counts.push(event),
      ...change,
    });
    const state = await server.start(songId);
    if (state.state !== "open" || !state.url) throw new Error("not open");
    return state.url;
  }

  /** The code spent by a phone: its cookie and the server's address. */
  async function phoneIn(change: Partial<PhoneServerOptions> = {}, songId: string | null = null): Promise<{ cookie: string; base: string }> {
    const url = await open(change, songId);
    const answer = await ask(url);
    const cookie = String(answer.headers["set-cookie"]).split(";")[0]!;
    return { cookie, base: new URL(url).origin };
  }

  beforeEach(async () => {
    folder = await mkdtemp(path.join(tmpdir(), "music-phone-"));
    outside = await mkdtemp(path.join(tmpdir(), "music-phone-outside-"));
    await mkdir(path.join(folder, "page"));
    await writeFile(path.join(folder, "page", "index.html"), "<!doctype html><title>phone</title>");
    await writeFile(path.join(folder, "page", "phone.js"), "console.log('phone')");
    await writeFile(path.join(folder, "page", "phone.css"), "body { margin: 0 }");
    await writeFile(path.join(folder, "Night drive.flac"), Buffer.alloc(1000, 7));
    await writeFile(path.join(outside, "secret.flac"), "not a song of theirs");
    await symlink(path.join(outside, "secret.flac"), path.join(folder, "Linked.flac"));
    await writeFile(path.join(folder, "phone-manifest.json"), "{}");
    states = [];
    counts = [];
    made = [];
    finishFile = null;
  });
  afterEach(async () => {
    server?.stop("stopped");
    await rm(folder, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  });

  it("puts a 128-bit key in the code, and nothing of the person or their songs", async () => {
    const url = await open({}, "Night drive");
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/k\/[A-Za-z0-9_-]{22}$/);
  });

  it("spends the key at its first use: a cookie for that phone, and the key out of the address bar", async () => {
    const url = await open();
    const first = await ask(url);
    expect(first.status).toBe(303);
    expect(first.headers.location).toBe("/");
    expect(String(first.headers["set-cookie"])).toMatch(/^songbrew=[A-Za-z0-9_-]{43}; HttpOnly; SameSite=Strict; Path=\/$/);
    expect(counts).toEqual(["connected"]);
    expect(states.at(-1)).toMatchObject({ state: "open", url: null, phones: 1 });
    // Used again without its cookie (a second phone, a camera that opened it first): says so, and lets nobody in.
    const again = await ask(url);
    expect(again.status).toBe(410);
    expect(again.headers["set-cookie"]).toBeUndefined();
    expect(again.body).toContain("Connect another phone");
    // In the phone page's look: its stylesheet, the one file a phone without the cookie may have (2026-12-14: bare
    // HTML until then), and nothing else of the page.
    expect(again.body).toContain('<link rel="stylesheet" href="/assets/phone.css">');
    const base = new URL(url).origin;
    expect((await ask(`${base}/assets/phone.css`)).status).toBe(200);
    expect((await ask(`${base}/assets/phone.js`)).status).toBe(404);
    // The phone already in, scanning again: back to its page.
    const cookie = String(first.headers["set-cookie"]).split(";")[0]!;
    expect((await ask(url, { cookie })).status).toBe(303);
  });

  it("answers nothing without the cookie, the same plain 404 whatever is asked", async () => {
    const url = await open();
    const base = new URL(url).origin;
    for (const where of ["/", "/api/songs", "/songs/Night%20drive/audio", "/assets/phone.js", "/k/AAAAAAAAAAAAAAAAAAAAAA", "/favicon.ico"]) {
      const answer = await ask(base + where);
      expect([where, answer.status, answer.body]).toEqual([where, 404, ""]);
    }
  });

  it("refuses a request naming another host, cookie or not (DNS rebinding)", async () => {
    const { cookie, base } = await phoneIn();
    expect((await ask(`${base}/api/songs`, { cookie })).status).toBe(200);
    expect((await ask(`${base}/api/songs`, { cookie, host: "evil.example:80" })).status).toBe(404);
  });

  it("answers only GET and HEAD", async () => {
    const { cookie, base } = await phoneIn();
    for (const method of ["POST", "PUT", "DELETE", "OPTIONS"]) expect((await ask(`${base}/api/songs`, { cookie, method })).status).toBe(404);
    expect((await ask(`${base}/`, { cookie, method: "HEAD" })).status).toBe(200);
  });

  it.skipIf(anotherAddress() === null)("takes the cookie only from the phone that spent the key", async () => {
    const { cookie, base } = await phoneIn();
    expect((await ask(`${base}/api/songs`, { cookie, from: anotherAddress()! })).status).toBe(404);
    expect((await ask(`${base}/api/songs`, { cookie })).status).toBe(200);
  });

  it("serves its page and the songs, opening on the song the code was for, with nothing of how each was made", async () => {
    const { cookie, base } = await phoneIn({}, "Night drive");
    expect((await ask(`${base}/`, { cookie })).body).toContain("<title>phone</title>");
    expect((await ask(`${base}/assets/phone.js`, { cookie })).headers["content-type"]).toBe("text/javascript; charset=utf-8");
    const songs = JSON.parse((await ask(`${base}/api/songs`, { cookie })).body) as { songs: Record<string, unknown>[]; first: string };
    expect(songs.first).toBe("Night drive");
    expect(Object.keys(songs.songs[0]!).sort()).toEqual(["heard", "id", "instrumental", "kept", "lengthSeconds", "lines", "lyrics", "madeAt", "songKey", "title"]);
  });

  it("never serves a path from the phone: traversal, encoded slashes, backslashes, null bytes and the build's other files are 404s", async () => {
    const { cookie, base } = await phoneIn();
    for (const where of ["/songs/..%2F..%2Fetc%2Fpasswd/audio", "/songs/%2e%2e/audio", "/songs/..%5C..%5Csecret/audio", "/songs/Night%20drive%00/audio",
      "/assets/../phone-manifest.json", "/phone-manifest.json", "/assets/", "/songs/%E0%A4%A/audio", "/files/../Night%20drive.flac"]) {
      expect([where, (await ask(base + where, { cookie })).status]).toEqual([where, 404]);
    }
  });

  it("won't follow a song's link out of the songs folder", async () => {
    const { cookie, base } = await phoneIn();
    expect((await ask(`${base}/songs/Linked/audio`, { cookie })).status).toBe(404);
  });

  it("plays a song from any point (byte ranges), counting each song played once", async () => {
    const { cookie, base } = await phoneIn();
    const part = await ask(`${base}/songs/Night%20drive/audio`, { cookie, range: "bytes=900-" });
    expect(part.status).toBe(206);
    expect(part.headers["content-range"]).toBe("bytes 900-999/1000");
    expect(part.body.length).toBe(100);
    await ask(`${base}/songs/Night%20drive/audio`, { cookie, range: "bytes=0-" });
    expect(counts.filter((count) => count === "played")).toHaveLength(1);
  });

  it("sends the safety headers on every answer, and no Server header", async () => {
    const { cookie, base } = await phoneIn();
    for (const answer of [await ask(`${base}/`, { cookie }), await ask(`${base}/nothing`)]) {
      expect(answer.headers).toMatchObject({ "cache-control": "no-store", "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "no-referrer" });
      expect(answer.headers["content-security-policy"]).toContain("default-src 'none'");
      expect(answer.headers["access-control-allow-origin"]).toBeUndefined();
      expect(answer.headers.server).toBeUndefined();
    }
  });

  it("closes after 30 refused requests, saying why", async () => {
    const base = new URL(await open()).origin;
    for (let tries = 0; tries < 30; tries++) await ask(`${base}/k/${"B".repeat(22)}`);
    expect(states.at(-1)).toEqual({ state: "off", ended: "refused" });
    await expect(ask(`${base}/`)).rejects.toThrow();
  });

  it("a new code ends the one before it, unspent, and a phone that scanned the old one is told to scan the new", async () => {
    const first = await open();
    server.anotherKey(null);
    const old = await ask(first);
    expect(old.status).toBe(410);
    expect(old.headers["set-cookie"]).toBeUndefined();
  });

  it("refuses a request whose target can't be read, as any other refusal (no 500)", async () => {
    const base = new URL(await open()).origin;
    const host = base.slice("http://".length);
    const answer = await new Promise<number>((resolve, reject) => {
      const sent = request({ host: "127.0.0.1", port: new URL(base).port, path: "http://a:99999/", headers: { host } }, (response) => resolve(response.statusCode ?? 0));
      sent.on("error", reject);
      sent.end();
    });
    expect(answer).toBe(404);
  });

  it("says when no phone has come, closes when unused, and counts a code no phone ever reached", async () => {
    await open({ timing: { idleMs: 120, waitMs: 40 } });
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(states.at(-1)).toMatchObject({ state: "open", waitedLong: true, phones: 0 });
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(states.at(-1)).toEqual({ state: "off", ended: "idle" });
    expect(counts).toEqual(["noPhone"]);
  });

  it("makes a file once, says how far along it is, then sends it to save under the song's name", async () => {
    const { cookie, base } = await phoneIn();
    const started = JSON.parse((await ask(`${base}/songs/Night%20drive/mp3`, { cookie })).body) as { job: string; state: string; percent: number };
    await new Promise((resolve) => setTimeout(resolve, 10));
    const asked = JSON.parse((await ask(`${base}/songs/Night%20drive/mp3`, { cookie })).body) as { job: string; state: string; percent: number };
    expect(asked).toMatchObject({ job: started.job, state: "making", percent: 50 });
    expect(made).toEqual([{ songId: "Night drive", kind: "mp3" }]);
    expect((await ask(`${base}/files/${started.job}`, { cookie })).status).toBe(404); // not ready yet
    finishFile!(new Uint8Array([1, 2, 3]));
    await new Promise((resolve) => setTimeout(resolve, 10));
    const file = await ask(`${base}/files/${started.job}`, { cookie });
    expect(file.status).toBe(200);
    expect(file.headers["content-type"]).toBe("audio/mpeg");
    expect(file.headers["content-disposition"]).toBe(`attachment; filename="Night drive.mp3"; filename*=UTF-8''Night%20drive.mp3`);
    expect(file.body).toBe("\u0001\u0002\u0003");
    await ask(`${base}/files/${started.job}`, { cookie });
    expect(counts.filter((count) => count === "saved")).toHaveLength(1);
    expect((await ask(`${base}/files/${started.job}`)).status).toBe(404); // the file too needs the cookie
  });

  it("says a failed file once, so the phone stops asking; asked again after that, it's made afresh", async () => {
    const { cookie, base } = await phoneIn({ makeFile: async () => { throw new Error("no encoder"); } });
    const status = async () => JSON.parse((await ask(`${base}/songs/Night%20drive/video`, { cookie })).body) as { job: string; state: string };
    const first = await status();
    await new Promise((resolve) => setTimeout(resolve, 10));
    const failed = await status();
    expect(failed).toMatchObject({ job: first.job, state: "failed" });
    const again = await status(); // the person pressed Make the video again
    expect(again.job).not.toBe(first.job);
  });

  it.skipIf(process.platform === "win32")("closes a song's file when the phone stops listening partway (every seek does)", async () => {
    const { cookie, base } = await phoneIn();
    await writeFile(path.join(folder, "Night drive.flac"), Buffer.alloc(8 * 1024 * 1024, 7)); // more than one read's worth
    const open = () => readdirSync("/dev/fd").length;
    const before = open();
    for (let tries = 0; tries < 10; tries++) {
      await new Promise<void>((resolve) => {
        const url = new URL(`${base}/songs/Night%20drive/audio`);
        const sent = request({ host: url.hostname, port: url.port, path: url.pathname, headers: { host: url.host, cookie, range: "bytes=0-" } }, (response) => {
          response.once("data", () => {
            sent.destroy();
            setTimeout(resolve, 20);
          });
        });
        sent.on("error", () => undefined);
        sent.end();
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(open() - before).toBeLessThanOrEqual(1);
  });

  it("answers a read that fails partway by closing that request, never an error in the app", async () => {
    const { cookie, base } = await phoneIn();
    await rm(path.join(folder, "Night drive.flac"));
    await mkdir(path.join(folder, "Night drive.flac")); // read as a file, it fails (EISDIR), as a drive gone would
    const uncaught: unknown[] = [];
    const listener = (error: unknown) => uncaught.push(error);
    process.on("uncaughtException", listener);
    await ask(`${base}/songs/Night%20drive/audio`, { cookie }).catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 100));
    process.off("uncaughtException", listener);
    expect(uncaught).toEqual([]);
  });

  it("stops at Stop: every connection closed, and nothing more answers", async () => {
    const { base } = await phoneIn();
    server.stop("stopped");
    expect(states.at(-1)).toEqual({ state: "off", ended: "stopped" });
    await expect(ask(`${base}/`)).rejects.toThrow();
  });
});
