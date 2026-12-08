/** A song as an MP3 or WAV file: Chromium decodes the FLAC, then audio-files.ts writes the format. An
 * MP3 carries the song's title, lyrics and a cover (id3.ts), which players show; few read a WAV's. */
import { wavBytes, type Samples } from "./audio-files.ts";
import type { Mp3Reply } from "./mp3-worker.ts";
import { coverArt } from "./cover-art.ts";
import { withId3 } from "./id3.ts";
import { APP_NAME, songUrl, type Song } from "./shared/app-api.ts";
import { decodeSong } from "./song-audio.ts";

export type ExportFormat = "mp3" | "wav";

export async function songFile(song: Song, format: ExportFormat): Promise<Uint8Array> {
  const samples = await decodeSong(songUrl(song.id));
  if (format === "wav") return wavBytes(samples);
  const [mp3, cover] = await Promise.all([mp3InWorker(samples), coverArt(song.title, APP_NAME).catch((error: unknown) => {
    console.error("cover_art_failed", error); // the song is still saved, with its title and lyrics
    return null;
  })]);
  return withId3(mp3, {
    title: song.title,
    lyrics: song.instrumental ? "" : song.text.lyrics,
    year: song.madeAt.slice(0, 4),
    lengthMs: song.lengthSeconds * 1000,
    software: APP_NAME,
    cover,
  });
}

/** The MP3 of a song's samples, made by LAME in its worker (mp3-worker.ts); the samples' buffers move to it. */
export function mp3InWorker(samples: Samples): Promise<Uint8Array> {
  const worker = new Worker(new URL("./mp3-worker.ts", import.meta.url), { type: "module" });
  return new Promise<Uint8Array>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<Mp3Reply>) => "file" in data ? resolve(data.file) : reject(new Error(`mp3_failed: ${data.failed}`));
    worker.onerror = (event) => reject(new Error(event.message));
    worker.postMessage(samples, samples.channels.map((channel) => channel.buffer));
  }).finally(() => worker.terminate());
}
