/** A song's sound as decoded samples, for the files people save (song-export.ts) and the waveform
 * the player draws (waveform.ts). Chromium decodes the FLAC. */
import type { Samples } from "./audio-files.ts";

export async function decodeSong(url: string): Promise<Samples> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`song not found: ${url}`);
  const context = new AudioContext();
  try {
    const audio = await context.decodeAudioData(await response.arrayBuffer());
    // Copies: the decoded buffer's own memory can't always be handed to a worker.
    const channels = Array.from({ length: Math.min(audio.numberOfChannels, 2) }, (_, index) => audio.getChannelData(index).slice());
    return { channels, sampleRate: audio.sampleRate };
  } finally {
    void context.close();
  }
}
