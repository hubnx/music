/**
 * What ships is a commit: a release's packages, the website's deploy and the public tree are made from exactly the
 * commit checked out, so each refuses, before any check or build runs, while a file differs from it: staged, unstaged
 * or untracked. Why: checks and builds read the working tree, not the commit, so a fix left uncommitted lets every
 * check pass while the commit pushed is broken; and the reverse ships code that is in no commit.
 *
 * Usage, from app/: node scripts/committed-tree.ts "<what is about to ship>" prints the commit, or fails naming the
 * changes (TREE_NOT_COMMITTED).
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const music = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** The commit checked out, once nothing in the repo differs from it; `what` names what's about to ship, for the refusal. */
export function committedTree(what: string, repo: string = music): string {
  const changed = execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: repo, encoding: "utf8" }).trimEnd();
  if (changed !== "") throw new Error(`TREE_NOT_COMMITTED: ${what} is made from a commit; commit or set aside these first:\n${changed}`);
  return execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const what = process.argv[2];
  if (!what) throw new Error('usage: node scripts/committed-tree.ts "<what is about to ship>"');
  console.log(committedTree(what));
}
