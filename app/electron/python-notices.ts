/**
 * The open-source notices of the Python packages the song engine runs on, read from the packages' own files: the
 * Mac App Store copy carries them (paths.ts › carried), the others' setup installs them (install.py, .venv). Shown by
 * the in-app licenses view (licenses.ts) and on the website's /licenses/ page (site/vite.config.ts), so the list
 * travels with every copy, as every Hub Nexus app's does (decided 2026-11-19).
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import type { ExtraNotice } from "../scripts/licenses/licenses.ts";

// A wheel's license files: PEP 639's licenses/ folder, or LICENSE, COPYING, NOTICE and AUTHORS files beside METADATA.
const NOTICE_FILE = /^(licen[cs]e|copying|notice|authors)([-._].*)?$/i;

/** A package whose wheel carries no license file, by lower-case name: its license's text, fetched once from its own
 * source (build-resources/notices/python/) and carried in the app's list (scripts/app-notices.ts). */
export type MissingNotices = Readonly<Record<string, { license: string; source: string; text: string }>>;

/** Where setup's packages are, from the engine's Python (`.venv/bin/python`, or `.venv\Scripts\python.exe`). */
export function sitePackagesOf(python: string): string | null {
  const venv = path.dirname(path.dirname(python));
  if (process.platform === "win32") return existsSync(path.join(venv, "Lib", "site-packages")) ? path.join(venv, "Lib", "site-packages") : null;
  const lib = path.join(venv, "lib");
  const version = existsSync(lib) ? readdirSync(lib).find((name) => /^python3\.\d+$/.test(name)) : undefined;
  return version ? path.join(lib, version, "site-packages") : null;
}

/** Every package in a site-packages folder, by name, with its version, license and the full text of its notices. */
export function pythonNotices(sitePackages: string, missing: MissingNotices = {}): ExtraNotice[] {
  if (!existsSync(sitePackages)) return [];
  const notices: ExtraNotice[] = [];
  for (const folder of readdirSync(sitePackages).filter((name) => name.endsWith(".dist-info")).sort()) {
    const info = path.join(sitePackages, folder);
    const metadata = readFileSync(path.join(info, "METADATA"), "utf8");
    const field = (name: string) => metadata.match(new RegExp(`^${name}: (.+)$`, "m"))?.[1]?.trim();
    const name = field("Name") ?? folder.replace(/-[^-]+\.dist-info$/, "");
    const version = field("Version") ?? "";
    const files = noticeFiles(info);
    const texts = files.map((file) => readFileSync(file, "utf8"));
    const known = missing[name.toLowerCase()];
    if (texts.length === 0 && known) texts.push(known.text);
    const license = field("License-Expression") ?? classifierLicense(metadata) ?? shortLicense(field("License")) ?? known?.license ?? "";
    const source = metadata.match(/^Project-URL: (?:Source|Repository|Source Code|Homepage), (.+)$/im)?.[1]?.trim() ?? field("Home-page") ?? known?.source;
    notices.push({ name: `${name} ${version}`.trim(), license, ...(source ? { source } : {}),
      text: texts.length ? texts.join("\n\n") : `${name} names no license file in its package; its license: ${license || "not stated"}.` });
  }
  return notices;
}

function noticeFiles(info: string): string[] {
  const found: string[] = [];
  const licenses = path.join(info, "licenses");
  if (existsSync(licenses)) for (const file of walk(licenses)) found.push(file);
  for (const name of readdirSync(info)) if (NOTICE_FILE.test(name) && statSync(path.join(info, name)).isFile()) found.push(path.join(info, name));
  return found;
}

function walk(folder: string): string[] {
  return readdirSync(folder).sort().flatMap((name) => {
    const file = path.join(folder, name);
    return statSync(file).isDirectory() ? walk(file) : [file];
  });
}

/** The License field when it names one ("MIT", "BSD-3-Clause", "Apache 2.0"), not when it pastes a whole text into
 * METADATA, whose first line is a rule of "=" (kiwisolver) or a title ("License agreement for matplotlib…"). */
function shortLicense(value: string | undefined): string | undefined {
  return value && value.length <= 40 && /^[A-Za-z0-9.+\-() ,/]+$/.test(value) && /[A-Za-z]/.test(value) && value.toUpperCase() !== "UNKNOWN" ? value : undefined;
}

function classifierLicense(metadata: string): string | undefined {
  const found = [...metadata.matchAll(/^Classifier: License :: (?:OSI Approved :: )?(.+)$/gm)].map((match) => match[1]!.trim());
  return found.length ? found.join(", ") : undefined;
}

/** Python itself, the interpreter the engine runs on (uv's CPython, carried or installed by setup): its LICENSE.txt,
 * which also names the libraries it's built with. A venv's Python finds its home in pyvenv.cfg. */
export function interpreterNotice(python: string): ExtraNotice | null {
  const homes = [path.dirname(python)];
  const config = path.join(path.dirname(path.dirname(python)), "pyvenv.cfg");
  if (existsSync(config)) {
    const home = readFileSync(config, "utf8").match(/^home\s*=\s*(.+)$/m)?.[1]?.trim();
    if (home) homes.unshift(home);
  }
  for (const home of homes) {
    const lib = path.join(home, "..", "lib");
    const candidates = [path.join(home, "LICENSE.txt"),
      ...(existsSync(lib) ? readdirSync(lib).filter((name) => /^python3\.\d+$/.test(name)).map((name) => path.join(lib, name, "LICENSE.txt")) : [])];
    const found = candidates.find((file) => existsSync(file));
    if (found) return { name: "Python", license: "PSF-2.0", source: "https://www.python.org", text: readFileSync(found, "utf8") };
  }
  return null;
}
