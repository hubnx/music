import type { MusicApi } from "./shared/app-api.ts";

declare global {
  interface Window {
    /** Exposed by electron/preload.ts. */
    music: MusicApi;
  }
}
