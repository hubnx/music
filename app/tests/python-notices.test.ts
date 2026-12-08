/**
 * The Python packages' notices in the licenses view and on /licenses/ (electron/python-notices.ts): read from each
 * package's own files, so a package with a notice is never shown without it, and one whose wheel carries none gets
 * the text found at its source rather than silence.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { interpreterNotice, pythonNotices, sitePackagesOf } from "../electron/python-notices.ts";

let folder = "";
beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), "python-notices-"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

function distInfo(sitePackages: string, name: string, version: string, metadata: string, files: Record<string, string> = {}) {
  const info = path.join(sitePackages, `${name}-${version}.dist-info`);
  mkdirSync(info, { recursive: true });
  writeFileSync(path.join(info, "METADATA"), `Metadata-Version: 2.4\nName: ${name}\nVersion: ${version}\n${metadata}`);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(info, file)), { recursive: true });
    writeFileSync(path.join(info, file), text);
  }
}

it("lists each package with its version, its license and the full text of every notice it carries", () => {
  distInfo(folder, "numpy", "2.3.5", "License-Expression: BSD-3-Clause\nProject-URL: Source, https://github.com/numpy/numpy\n",
    { "licenses/LICENSE.txt": "numpy's text", "licenses/vendored/LICENSE": "a vendored part's text" });
  distInfo(folder, "certifi", "2026.1.4", "License: MPL-2.0\nHome-page: https://github.com/certifi/python-certifi\n", { LICENSE: "MPL text" });
  expect(pythonNotices(folder)).toEqual([
    { name: "certifi 2026.1.4", license: "MPL-2.0", source: "https://github.com/certifi/python-certifi", text: "MPL text" },
    { name: "numpy 2.3.5", license: "BSD-3-Clause", source: "https://github.com/numpy/numpy", text: "numpy's text\n\na vendored part's text" },
  ]);
});

it("reads the license from the classifiers when the License field pastes a whole text, and says so when none is named", () => {
  distInfo(folder, "scipy", "1.17.0", `License: ${"Copyright (c) 2001 ".repeat(10)}\nClassifier: License :: OSI Approved :: BSD License\n`, { "LICENSE.txt": "x" });
  distInfo(folder, "kiwisolver", "1.4.9", "License: =========================\n", { LICENSE: "y" });
  distInfo(folder, "ffmpy", "1.0.0", "License: MIT\n", { LICENSE: "z" });
  distInfo(folder, "mystery", "1.0", "");
  const [ffmpy, kiwisolver, mystery, scipy] = pythonNotices(folder);
  expect(scipy?.license).toBe("BSD License");
  expect(kiwisolver?.license).toBe(""); // a rule of "=" is the start of a pasted text, not a license's name
  expect(ffmpy?.license).toBe("MIT");
  expect(mystery?.text).toBe("mystery names no license file in its package; its license: not stated.");
});

it("gives a package whose wheel carries no license file the text found at its source", () => {
  distInfo(folder, "sentencepiece", "0.2.1", "");
  expect(pythonNotices(folder, { sentencepiece: { license: "Apache-2.0", source: "https://github.com/google/sentencepiece", text: "Apache text" } }))
    .toEqual([{ name: "sentencepiece 0.2.1", license: "Apache-2.0", source: "https://github.com/google/sentencepiece", text: "Apache text" }]);
});

it("finds setup's packages and Python's own license from the engine's Python, as a venv lays them out", () => {
  const home = path.join(folder, "python", "cpython-3.12", "bin");
  mkdirSync(home, { recursive: true });
  mkdirSync(path.join(folder, "python", "cpython-3.12", "lib", "python3.12"), { recursive: true });
  writeFileSync(path.join(folder, "python", "cpython-3.12", "lib", "python3.12", "LICENSE.txt"), "PSF text");
  const venv = path.join(folder, "tree", ".venv");
  mkdirSync(path.join(venv, "bin"), { recursive: true });
  writeFileSync(path.join(venv, "pyvenv.cfg"), `home = ${home}\n`);
  if (process.platform !== "win32") {
    mkdirSync(path.join(venv, "lib", "python3.12", "site-packages"), { recursive: true });
    expect(sitePackagesOf(path.join(venv, "bin", "python"))).toBe(path.join(venv, "lib", "python3.12", "site-packages"));
  }
  expect(interpreterNotice(path.join(venv, "bin", "python"))).toMatchObject({ name: "Python", license: "PSF-2.0", text: "PSF text" });
  expect(pythonNotices(path.join(folder, "nowhere"))).toEqual([]);
});
