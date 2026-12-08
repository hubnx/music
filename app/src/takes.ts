/** Songs as the window shows them: the takes made by "Make another take" grouped under their song,
 * so trying again never clutters the list (Ohm Studio's Take Lab, SongForge's variation groups:
 * docs/features/takes-and-editing.md). The library keeps each take as its own file; Song.songKey links them. */
import type { Song } from "./shared/app-api.ts";

/** What grouping reads of a take: the window's whole Song, or the phone's (PhoneSong). */
type Take = Pick<Song, "songKey" | "madeAt" | "kept">;

export interface SongGroup<Of extends Take = Song> {
  takes: Of[]; // the oldest first
  shown: Of; // where the list and the song panel start: the take kept, or else the newest
}

/** The songs, the one with the newest take first. */
export function groupTakes<Of extends Take>(songs: Of[]): SongGroup<Of>[] {
  const groups = new Map<string, Of[]>();
  for (const song of [...songs].sort((first, second) => first.madeAt.localeCompare(second.madeAt))) {
    groups.set(song.songKey, [...(groups.get(song.songKey) ?? []), song]);
  }
  return [...groups.values()]
    .map((takes) => ({ takes, shown: takes.find((take) => take.kept) ?? takes.at(-1)! }))
    .sort((first, second) => second.takes.at(-1)!.madeAt.localeCompare(first.takes.at(-1)!.madeAt));
}

/** A take's lasting key: its song's and when it was made. Its id is its file's name, which a rename changes. */
export function takeKey(song: Song): string {
  return `${song.songKey} ${song.madeAt}`;
}

export function groupOf(groups: SongGroup[], songId: string | null): SongGroup | undefined {
  return groups.find((group) => group.takes.some((take) => take.id === songId));
}
