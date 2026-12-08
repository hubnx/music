import { expect, it } from "vitest";
import { withId3 } from "../src/id3.ts";

const mp3 = new Uint8Array([0xff, 0xfb, 0x90, 0x00]); // the start of an MP3 frame
const tags = { title: "Café de noche", lyrics: "[Verse]\nRain", year: "2026", lengthMs: 150000, software: "Songbrew", cover: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) };

/** The frames of an ID3v2.3 tag, read back by their four-letter ids. */
function framesOf(file: Uint8Array): Map<string, Uint8Array> {
  const size = (file[6]! << 21) | (file[7]! << 14) | (file[8]! << 7) | file[9]!;
  const frames = new Map<string, Uint8Array>();
  for (let offset = 10; offset < 10 + size;) {
    const id = String.fromCharCode(...file.slice(offset, offset + 4));
    const length = new DataView(file.buffer, file.byteOffset + offset + 4, 4).getUint32(0);
    frames.set(id, file.slice(offset + 10, offset + 10 + length));
    offset += 10 + length;
  }
  return frames;
}

function utf16Text(content: Uint8Array): string {
  return new TextDecoder("utf-16le").decode(content.slice(3)); // past the encoding byte and the byte order mark
}

it("puts a tag players read in front of the MP3, the MP3 untouched after it", () => {
  const file = withId3(mp3, tags);
  expect(String.fromCharCode(...file.slice(0, 3))).toBe("ID3");
  expect([file[3], file[4]]).toEqual([3, 0]);
  expect(file.slice(-4)).toEqual(mp3);
});

it("carries the title, any letters, the year, the length and what made it", () => {
  const frames = framesOf(withId3(mp3, tags));
  expect(utf16Text(frames.get("TIT2")!)).toBe("Café de noche");
  expect(utf16Text(frames.get("TYER")!)).toBe("2026");
  expect(utf16Text(frames.get("TLEN")!)).toBe("150000");
  expect(utf16Text(frames.get("TSSE")!)).toBe("Songbrew");
});

it("carries the lyrics and the cover, and no lyrics frame for a song without singing", () => {
  const frames = framesOf(withId3(mp3, tags));
  expect(new TextDecoder("utf-16le").decode(frames.get("USLT")!.slice(10))).toBe("[Verse]\nRain");
  expect(frames.get("APIC")!.slice(-4)).toEqual(tags.cover);
  expect(framesOf(withId3(mp3, { ...tags, lyrics: "" })).has("USLT")).toBe(false);
});
