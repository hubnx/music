import { existsSync, renameSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { resolvePaths } from "../electron/paths.ts";

let folder: string;
let paths: { appData: string; music: string; userData: string };
vi.mock("electron", () => ({
  app: {
    isPackaged: true,
    setName: vi.fn(),
    getPath: (name: keyof typeof paths) => paths[name],
    setPath: (name: keyof typeof paths, value: string) => { paths[name] = value; },
  },
}));
vi.mock("node:fs", { spy: true });

beforeEach(async () => {
  vi.mocked(renameSync).mockClear();
  folder = await mkdtemp(path.join(tmpdir(), "music-rename-"));
  paths = { appData: path.join(folder, "appData"), music: path.join(folder, "Music"), userData: "" };
  vi.stubEnv("XDG_DATA_HOME", path.join(folder, "data"));
  vi.stubGlobal("process", { ...process, resourcesPath: folder });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await rm(folder, { recursive: true, force: true });
});

async function put(folder: string, file: string, contents: string) {
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, file), contents);
}

it.each(["absent", "present"])("leaves test data alone when Songbrew data is %s", async (state) => {
  const old = path.join(paths.appData, "Song Maker");
  const current = path.join(paths.appData, "Songbrew");
  await put(old, "settings.json", "test settings");
  if (state === "present") await put(current, "settings.json", "current settings");

  const result = resolvePaths();
  expect(result.songsFolderMovedFrom).toBeNull();
  expect(renameSync).not.toHaveBeenCalled();
  expect(paths.userData).toBe(current);
  expect(result.data).toBe(process.platform === "linux" ? path.join(folder, "data", "Songbrew") : current);
  expect(await readFile(path.join(old, "settings.json"), "utf8")).toBe("test settings");
  if (state === "present") expect(await readFile(path.join(current, "settings.json"), "utf8")).toBe("current settings");
  else expect(existsSync(current)).toBe(false);
});

it("moves Songbrew songs first and leaves Song Maker songs alone on both launches", async () => {
  const newer = path.join(paths.music, "Songbrew");
  const older = path.join(paths.music, "Song Maker");
  const destination = path.join(paths.music, "hubnx Music");
  await put(newer, "song.flac", "newer song");
  await put(older, "song.flac", "older song");

  const first = resolvePaths();
  expect(first.defaultSongs).toBe(destination);
  expect(first.songsFolderMovedFrom).toBe(newer);
  expect(existsSync(newer)).toBe(false);
  expect(await readFile(path.join(destination, "song.flac"), "utf8")).toBe("newer song");
  expect(resolvePaths().songsFolderMovedFrom).toBeNull();
  expect(await readFile(path.join(destination, "song.flac"), "utf8")).toBe("newer song");
  expect(await readFile(path.join(older, "song.flac"), "utf8")).toBe("older song");
});

it("moves Song Maker songs when that is the only earlier Music folder", async () => {
  const from = path.join(paths.music, "Song Maker");
  await put(from, "song.flac", "early song");

  expect(resolvePaths().songsFolderMovedFrom).toBe(from);
  expect(existsSync(from)).toBe(false);
  expect(await readFile(path.join(paths.music, "hubnx Music", "song.flac"), "utf8")).toBe("early song");
});

it("leaves both folders intact when the destination already exists", async () => {
  const from = path.join(paths.music, "Songbrew");
  const destination = path.join(paths.music, "hubnx Music");
  await put(from, "song.flac", "previous song");
  await put(destination, "song.flac", "current song");

  expect(resolvePaths().songsFolderMovedFrom).toBeNull();
  expect(renameSync).not.toHaveBeenCalled();
  expect(await readFile(path.join(from, "song.flac"), "utf8")).toBe("previous song");
  expect(await readFile(path.join(destination, "song.flac"), "utf8")).toBe("current song");
});

it("logs a failed rename and reports no move", async () => {
  const from = path.join(paths.music, "Songbrew");
  await put(from, "song.flac", "original song");
  const failure = new Error("Access denied");
  vi.mocked(renameSync).mockImplementationOnce(() => { throw failure; });
  const log = vi.spyOn(console, "error").mockImplementation(() => {});

  expect(resolvePaths().songsFolderMovedFrom).toBeNull();
  expect(log).toHaveBeenCalledWith("renamed_folder_not_moved", from, failure);
  expect(await readFile(path.join(from, "song.flac"), "utf8")).toBe("original song");
  expect(existsSync(path.join(paths.music, "hubnx Music"))).toBe(false);
});
