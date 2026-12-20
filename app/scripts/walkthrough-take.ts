import { isDeepStrictEqual } from "node:util";
import { songUrl, type Song, type SongProgress, type TakeSource } from "../src/shared/app-api.ts";

export type Action = { kind: "new"; instrumental: boolean } | { kind: "another" }
  | Omit<Extract<TakeSource, { kind: "redo" }>, "takeMadeAt">
  | Omit<Extract<TakeSource, { kind: "restyle" }>, "takeMadeAt">;

export interface Take {
  requestId: string;
  song: Song;
}

export interface Press {
  source: Song | null;
  offset: number;
  action: Action;
}

/** Only Make another take can select a result filed before the press. The walkthrough starts with an empty library. */
export function requestedTake({ source, offset, action }: Press, events: SongProgress[], src: string | null, songs: Song[]): Take | undefined {
  const song = songs.find((record) => songUrl(record.id) === src);
  if (!song || song.id === source?.id) return;
  const since = events.slice(offset);
  const candidates = action.kind === "another" ? events : since;
  const done = candidates.find((event) => event.state === "done" && event.song.id === song.id);
  if (done?.state !== "done" || done.song.songKey !== song.songKey || done.song.madeAt !== song.madeAt) return;
  if (done.song.instrumental !== song.instrumental || !isDeepStrictEqual(done.song.madeFrom, song.madeFrom)) return;

  if (action.kind === "new") {
    // New songs start with writing. Extra takes of these lyrics go straight to music.
    if (since.find((event) => event.state === "writing")?.songId !== done.songId) return;
    if (song.madeFrom || song.instrumental !== action.instrumental || song.songKey === source?.songKey) return;
    if (events.slice(0, offset).some((event) => event.state === "done" && event.song.songKey === song.songKey)) return;
  } else {
    if (!source || song.songKey !== source.songKey || song.instrumental !== source.instrumental) return;
    const expected = action.kind === "another" ? null : { ...action, takeMadeAt: source.madeAt };
    if (!isDeepStrictEqual(song.madeFrom, expected)) return;
  }
  return { requestId: done.songId, song };
}

export function hearingReady({ requestId, song }: Take, events: SongProgress[]): boolean {
  return song.instrumental || events.some((event) => event.state === "heard" && event.songId === requestId
    && event.song.id === song.id && event.song.heard?.length);
}
