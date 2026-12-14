/**
 * What ships is a commit (scripts/committed-tree.ts): a change left out of the commit, in any of git's three states, must
 * stop a release before its checks run, or they pass on a tree the commit doesn't hold.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { committedTree } from "../scripts/committed-tree.ts";

let repo = "";
const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { cwd: repo, encoding: "utf8" }).trim();

beforeEach(() => {
  repo = mkdtempSync(path.join(tmpdir(), "committed-tree-"));
  git("init", "-q");
  writeFileSync(path.join(repo, "a.ts"), "export const a = 1;\n");
  git("add", "a.ts");
  git("commit", "-q", "-m", "first");
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

it("gives the commit when nothing differs from it", () => {
  expect(committedTree("the test", repo)).toBe(git("rev-parse", "HEAD"));
});

it("refuses an unstaged, a staged or an untracked change, naming the file", () => {
  writeFileSync(path.join(repo, "a.ts"), "export const a = 2;\n");
  expect(() => committedTree("the test", repo)).toThrow(/TREE_NOT_COMMITTED[\s\S]*a\.ts/);
  git("add", "a.ts");
  expect(() => committedTree("the test", repo)).toThrow(/TREE_NOT_COMMITTED[\s\S]*a\.ts/);
  git("commit", "-q", "-m", "second");
  writeFileSync(path.join(repo, "b.ts"), "export const b = 1;\n");
  expect(() => committedTree("the test", repo)).toThrow(/TREE_NOT_COMMITTED[\s\S]*b\.ts/);
});
