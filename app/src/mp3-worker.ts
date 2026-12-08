/** Encodes MP3 off the window's thread: a 3-minute song takes seconds, and the window stays usable.
 * LAME is loaded here, at run time, from its own file beside the window's (audio-files.ts › LAME_FILE). */
import { LAME_FILE, mp3Bytes, type Lame, type Samples } from "./audio-files.ts";

/** A file, or why there's none: a failure in an async handler would never reach the window's onerror. */
export type Mp3Reply = { file: Uint8Array } | { failed: string };

// This worker runs from assets/, beside index.html's folder. `self.location`, not import.meta.url, which
// Vite would read as a file to bundle.
const lame = import(/* @vite-ignore */ new URL(`../${LAME_FILE}`, self.location.href).href) as Promise<Lame>;

self.onmessage = async (event: MessageEvent<Samples>) => {
  try {
    const file = mp3Bytes(event.data, await lame);
    self.postMessage({ file } satisfies Mp3Reply, { transfer: [file.buffer] });
  } catch (error) {
    self.postMessage({ failed: String(error) } satisfies Mp3Reply);
  }
};
