import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { moveRenamedFolders } from "../electron/renamed-folders.ts";

let folder: string;
beforeEach(async () => { folder = await mkdtemp(path.join(tmpdir(), "music-rename-")); });
afterEach(async () => { await rm(folder, { recursive: true, force: true }); });

it("a test install's folders take the new name, with what's in them", async () => {
  await mkdir(path.join(folder, "Song Maker", "models"), { recursive: true });
  await writeFile(path.join(folder, "Song Maker", "models", "weights"), "8 GB of them");
  moveRenamedFolders([{ from: path.join(folder, "Song Maker"), to: path.join(folder, "Songbrew") }]);
  expect(await readFile(path.join(folder, "Songbrew", "models", "weights"), "utf8")).toBe("8 GB of them");
  expect(existsSync(path.join(folder, "Song Maker"))).toBe(false);
});

it("never moves over a folder the new name already has", async () => {
  await mkdir(path.join(folder, "Song Maker"));
  await mkdir(path.join(folder, "Songbrew"));
  await writeFile(path.join(folder, "Songbrew", "settings.json"), "new");
  moveRenamedFolders([{ from: path.join(folder, "Song Maker"), to: path.join(folder, "Songbrew") }]);
  expect(await readFile(path.join(folder, "Songbrew", "settings.json"), "utf8")).toBe("new");
  expect(existsSync(path.join(folder, "Song Maker"))).toBe(true);
});

it("moves the default songs folder from the newest earlier name only, and says what moved (the rename to hubnx Music)", async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "renamed-"));
  await mkdir(path.join(folder, "Songbrew"));
  await writeFile(path.join(folder, "Songbrew", "song.flac"), "a song");
  await mkdir(path.join(folder, "Song Maker"));
  const moves = ["Songbrew", "Song Maker"].map((name) => ({ from: path.join(folder, name), to: path.join(folder, "hubnx Music") }));
  expect(moveRenamedFolders(moves)).toEqual([moves[0]]);
  expect(await readFile(path.join(folder, "hubnx Music", "song.flac"), "utf8")).toBe("a song");
  expect(moveRenamedFolders(moves)).toEqual([]); // once: the next start finds the new folder there
  await rm(folder, { recursive: true, force: true });
});

