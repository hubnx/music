import { afterEach, expect, it, vi } from "vitest";
import { keepDraft, readDraft } from "../src/draft.ts";

function storage(items = new Map<string, string>()) {
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

afterEach(() => vi.unstubAllGlobals());

it("the form comes back as it was after a restart", () => {
  vi.stubGlobal("localStorage", storage());
  const draft = { idea: "a happy birthday song", lyricsChoice: "write", myLyrics: "[Verse]\nRain", length: "180", name: "Maya", occasion: "Birthday" };
  keepDraft(draft);
  expect(readDraft()).toEqual(draft);
});

it("a draft kept before the name box comes back with no name", () => {
  vi.stubGlobal("localStorage", storage(new Map([["draft", JSON.stringify({ idea: "x", lyricsChoice: "write", myLyrics: "", length: "" })]])));
  expect(readDraft()).toMatchObject({ name: "", occasion: "" });
});

it("a draft it can't read, or none, leaves the form empty", () => {
  vi.stubGlobal("localStorage", storage(new Map([["draft", "{"]])));
  expect(readDraft()).toBeNull();
  vi.stubGlobal("localStorage", storage());
  expect(readDraft()).toBeNull();
});

it("storage that refuses never breaks the form", () => {
  vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); } });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  expect(() => keepDraft({ idea: "x", lyricsChoice: "write", myLyrics: "", length: "", name: "", occasion: "" })).not.toThrow();
  expect(readDraft()).toBeNull();
});
