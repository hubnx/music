/**
 * An ID3v2.3 tag in front of an MP3, so a saved song shows its title, lyrics and cover art in Apple
 * Music, Windows' players and on phones (asked for in rivals' trackers: docs/features/export-and-sharing.md).
 * Version 2.3 because more players read it than 2.4. Text is UTF-16 with a byte order mark, as 2.3
 * has no UTF-8.
 */
export interface SongTags {
  title: string;
  lyrics: string; // empty: none
  year: string;
  lengthMs: number;
  software: string; // the app that made it, "made with"
  cover: Uint8Array | null; // a JPEG (cover-art.ts)
}

export function withId3(mp3: Uint8Array, tags: SongTags): Uint8Array {
  const frames = [
    textFrame("TIT2", tags.title),
    textFrame("TYER", tags.year),
    textFrame("TLEN", String(Math.round(tags.lengthMs))),
    textFrame("TSSE", tags.software),
    ...(tags.lyrics.trim() ? [lyricsFrame(tags.lyrics)] : []),
    ...(tags.cover ? [coverFrame(tags.cover)] : []),
  ];
  const body = concat(frames);
  return concat([ascii("ID3"), new Uint8Array([3, 0, 0]), synchsafe(body.length), body, mp3]);
}

function textFrame(id: string, text: string): Uint8Array {
  return frame(id, concat([new Uint8Array([1]), utf16(text)]));
}

/** Unsynchronised lyrics: encoding, language, an empty description, the lyrics. */
function lyricsFrame(lyrics: string): Uint8Array {
  return frame("USLT", concat([new Uint8Array([1]), ascii("eng"), utf16(""), new Uint8Array([0, 0]), utf16(lyrics)]));
}

/** The front cover: encoding, MIME type, picture type 3 (front cover), an empty description, the picture. */
function coverFrame(jpeg: Uint8Array): Uint8Array {
  return frame("APIC", concat([new Uint8Array([0]), ascii("image/jpeg"), new Uint8Array([0, 3, 0]), jpeg]));
}

function frame(id: string, content: Uint8Array): Uint8Array {
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, content.length); // frame sizes in 2.3 are plain big-endian
  return concat([ascii(id), size, new Uint8Array([0, 0]), content]);
}

/** The tag's size, 7 bits to a byte, so no byte of it can look like the start of an MP3 frame. */
function synchsafe(size: number): Uint8Array {
  return new Uint8Array([(size >> 21) & 0x7f, (size >> 14) & 0x7f, (size >> 7) & 0x7f, size & 0x7f]);
}

function utf16(text: string): Uint8Array {
  const bytes = new Uint8Array(2 + text.length * 2);
  bytes.set([0xff, 0xfe]); // little-endian
  for (let index = 0; index < text.length; index += 1) {
    const unit = text.charCodeAt(index);
    bytes[2 + index * 2] = unit & 0xff;
    bytes[3 + index * 2] = unit >> 8;
  }
  return bytes;
}

function ascii(text: string): Uint8Array {
  return Uint8Array.from(text, (character) => character.charCodeAt(0));
}

function concat(parts: Uint8Array[]): Uint8Array {
  const joined = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
  }
  return joined;
}
