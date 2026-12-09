/**
 * The Python and packages the Mac App Store's copy carries (docs/features/distribution.md › The store copies: Apple
 * refuses an app that downloads code, 2.4.5(iv) and 2.5.2, so its setup downloads only the models): uv's own CPython
 * for the target machine, the newest 3.12 the carried uv offers, as setup's `uv sync --python 3.12` takes on a Mac;
 * ACE-Step's locked packages and the recognizer (engine/install.py's MLX_WHISPER), installed for that machine from
 * wheels only; and ACE-Step's code, unpacked from the checked archive. Everything is compiled to bytecode here, so
 * the app writes nothing into itself at run time (its bundle is sealed). Built on this Intel Mac for Apple chips;
 * `x64` builds the Intel copy that only checks the sandbox (scripts/check-sandbox.ts): PyTorch has no Intel Mac
 * build, so that copy carries Python and ACE-Step's code alone, enough to start and refuse setup.
 * Into music/local/carried-python/<arch>/, which each run replaces (uv's downloads stay in local/uv-cache), with
 * `carried.json`: the Python, the packages and their licenses, and every Mach-O file, which package.ts signs.
 *
 *   pnpm exec node scripts/carried-python.ts arm64|x64
 */
import { execFileSync, spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ACE_STEP_ARCHIVE } from "../src/shared/app-api.ts";
import { appFolder } from "./start.ts";

export type CarriedArch = "arm64" | "x64";

const music = path.resolve(appFolder, "..");
const local = path.join(music, "local");
const uv = path.join(local, "tools", "uv");
const UV_ARCH = { arm64: "aarch64", x64: "x86_64" } as const;
// The engine needs macOS 14 or later (engine/install.py › python_for_this_computer), which PyTorch's Mac wheels
// also ask for: uv picks wheels for macOS 12 unless told.
const MACOS = "14.0";
// Apple's automated review refuses a binary that imports these from Accelerate, which it counts as non-public (2.5.1,
// 0.1.33's rejection, 2026-11-15): SciPy's macOS 14 wheels link Accelerate and import them. The build refuses any
// carried file that still does (privateImports); add a name here when Apple names another.
const APPLE_PRIVATE_SYMBOLS = ["_dcabs1_", "_lsame_", "_xerbla_array__"];
// So SciPy comes from its macOS 12 wheel instead, which carries its own OpenBLAS, its symbols prefixed (scipy_…), and
// imports nothing of Accelerate's LAPACK.
const SCIPY_MACOS = "12.0";
// Apple's automated review reads the text "itms-services" (iOS's install-an-app address) in any carried file as the
// app installing code (2.5.2, the store's 0.1.48, rejected 2026-12-08), though only two address tables name it:
// CPython's urllib.parse and Werkzeug's urls, which keeps an address's "//" for it. CPython's own App Store builds
// remove the same entry (its configure option --with-app-store-compliance, 3.13). Each is removed below, failing loudly
// if its text changes, and the build refuses any carried file that still holds the string (refusedStrings).
const APPLE_REFUSED_STRINGS = ["itms-services"];
const ADDRESS_TABLE_EDITS = [
  { file: "python/lib/python3.12/urllib/parse.py", from: "'ws', 'wss', 'itms-services']", to: "'ws', 'wss']" },
  { file: "packages/werkzeug/urls.py",
    from: "# Python < 3.12\n# itms-services was worked around in previous iri_to_uri implementations, but\n# we can tell Python directly that it needs to preserve the //.\nif \"itms-services\" not in urllib.parse.uses_netloc:\n    urllib.parse.uses_netloc.append(\"itms-services\")\n",
    to: "" },
];
// What the app needs of Python at run time: the rest (its tests, Tk and IDLE, headers, a static library) is a
// hundred megabytes, and Tk's libraries more code to sign.
const NOT_CARRIED = ["include", "share", "lib/python3.12/test", "lib/python3.12/idlelib", "lib/python3.12/tkinter",
  "lib/python3.12/turtledemo", "lib/python3.12/ensurepip", "lib/python3.12/config-3.12-darwin"];

export interface Carried {
  arch: CarriedArch;
  python: string; // e.g. 3.12.16
  packages: { name: string; version: string; license: string }[];
  machO: string[]; // relative to the carried folder: every file macOS runs or loads, each signed by package.ts
  bytes: number;
}

export function carriedFolder(arch: CarriedArch): string {
  return path.join(local, "carried-python", arch);
}

export function buildCarriedPython(arch: CarriedArch): Carried {
  const out = carriedFolder(arch);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const environment = { ...process.env, UV_CACHE_DIR: path.join(local, "uv-cache"), UV_PYTHON_INSTALL_DIR: path.join(local, "python"),
    MACOSX_DEPLOYMENT_TARGET: MACOS };
  const run = (args: string[], cwd?: string) => execFileSync(uv, args, { cwd, env: environment, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });

  // CPython for the target machine, the newest 3.12 the carried uv offers.
  const offered = [...run(["python", "list", "--all-arches", "--all-platforms"]).matchAll(new RegExp(`^cpython-3\\.12\\.(\\d+)-macos-${UV_ARCH[arch]}-none\\s`, "gm"))];
  const patch = Math.max(...offered.map((match) => Number(match[1])));
  if (!Number.isFinite(patch)) throw new Error(`CARRIED_NO_PYTHON: uv offers no CPython 3.12 for ${arch} Macs`);
  const python = `3.12.${patch}`;
  const installs = path.join(out, "python-install");
  run(["python", "install", `cpython-${python}-macos-${UV_ARCH[arch]}-none`, "--install-dir", installs, "--no-bin", "--no-registry"]);
  const installed = readdirSync(installs).find((name) => name.startsWith(`cpython-${python}-macos-${UV_ARCH[arch]}`));
  if (!installed) throw new Error(`CARRIED_NO_PYTHON: uv installed nothing for ${python} in ${installs}`);
  renameSync(path.join(installs, installed), path.join(out, "python"));
  rmSync(installs, { recursive: true, force: true });
  for (const part of NOT_CARRIED) rmSync(path.join(out, "python", part), { recursive: true, force: true });
  for (const name of readdirSync(path.join(out, "python", "lib"))) {
    if (/^(tcl|tk|itcl|thread)\d/i.test(name) || /^lib(tcl|tk)/.test(name)) rmSync(path.join(out, "python", "lib", name), { recursive: true, force: true });
  }
  const dynload = path.join(out, "python", "lib", "python3.12", "lib-dynload");
  for (const name of readdirSync(dynload)) if (name.startsWith("_tkinter")) rmSync(path.join(dynload, name));

  // ACE-Step's code, from the archive the app carries (checked against engine/ace-step.json by package.ts's fetch).
  const archive = path.join(local, "ace-step", ACE_STEP_ARCHIVE);
  if (!existsSync(archive)) throw new Error(`CARRIED_NO_ACE_STEP: ${archive} is missing; package.ts fetches it`);
  const unpacked = path.join(out, "ace-step-unpacked");
  mkdirSync(unpacked);
  execFileSync("tar", ["-xzf", archive, "-C", unpacked]);
  const [top] = readdirSync(unpacked);
  renameSync(path.join(unpacked, top!), path.join(out, "ace-step"));
  rmSync(unpacked, { recursive: true, force: true });

  // ACE-Step's locked packages for this machine and the recognizer, as setup installs them on a Mac, from wheels only.
  const packagesFolder = path.join(out, "packages");
  let packages: Carried["packages"] = [];
  if (arch === "arm64") {
    const locked = run(["export", "--frozen", "--no-hashes", "--no-dev", "--no-emit-project", "--no-emit-local", "--no-header",
      "--no-annotate", "--format", "requirements-txt"], path.join(out, "ace-step"));
    writeFileSync(path.join(out, "requirements.txt"), locked);
    run(["pip", "install", "--target", packagesFolder, "--python-platform", `${UV_ARCH[arch]}-apple-darwin`, "--python-version", python,
      "--only-binary", ":all:", "-r", path.join(out, "requirements.txt"), recogniser()]);
    const scipy = /^scipy==(\S+)$/m.exec(locked)?.[1];
    if (scipy) {
      execFileSync(uv, ["pip", "install", "--target", packagesFolder, "--python-platform", `${UV_ARCH[arch]}-apple-darwin`, "--python-version", python,
        "--only-binary", ":all:", "--no-deps", "--reinstall", `scipy==${scipy}`],
      { env: { ...environment, MACOSX_DEPLOYMENT_TARGET: SCIPY_MACOS }, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
    }
    // Their command scripts start with this Mac's own Python path, and the app never runs them.
    rmSync(path.join(packagesFolder, "bin"), { recursive: true, force: true });
    packages = licences(packagesFolder);
  }

  for (const edit of ADDRESS_TABLE_EDITS) {
    const file = path.join(out, edit.file);
    if (!existsSync(file)) continue;
    const text = readFileSync(file, "utf8");
    if (!text.includes(edit.from)) {
      if (APPLE_REFUSED_STRINGS.some((refused) => text.includes(refused))) throw new Error(`CARRIED_EDIT_STALE: ${edit.file} changed; remove its ${APPLE_REFUSED_STRINGS.join(", ")} again by hand`);
      continue;
    }
    writeFileSync(file, text.replace(edit.from, edit.to));
  }

  // Bytecode for every module, checked by hash rather than time: the installer keeps no file times, and a sealed
  // bundle can't take the files Python would write. Bytecode is the same on every machine for one Python version,
  // so this Mac's 3.12 compiles it. A few test files written for older Pythons don't compile, and needn't.
  const compiling = spawnSync(uv, ["run", "--no-project", "--python", "3.12", "python", "-m", "compileall", "-q", "-j", "0",
    "--invalidation-mode", "unchecked-hash", "-s", out, ...["python/lib/python3.12", "packages", "ace-step"].map((part) => path.join(out, part))
      .filter((folder) => existsSync(folder))], { env: environment, encoding: "utf8" });
  if (compiling.status !== 0 && compiling.status !== 1) throw new Error(`CARRIED_COMPILE_FAILED: ${compiling.stderr || compiling.error}`);
  const uncompiled = (compiling.stdout.match(/^\*\*\* Error compiling/gm) ?? []).length;
  if (uncompiled) console.warn(`carried_uncompiled: ${uncompiled} files Python 3.12 can't compile (old tests), left as source`);

  const machO = machOFiles(out);
  const flagged = privateImports(out, machO, arch);
  if (flagged.length) throw new Error(`CARRIED_PRIVATE_SYMBOLS: Apple's review refuses these imports: ${flagged.slice(0, 10).join("; ")}`);
  const refused = refusedStrings(out);
  if (refused.length) throw new Error(`CARRIED_REFUSED_STRING: Apple's review refuses these files: ${refused.slice(0, 10).join("; ")}`);
  const wrongArch = machO.filter((file) => !execFileSync("lipo", ["-archs", path.join(out, file)], { encoding: "utf8" }).split(/\s+/).includes(arch === "arm64" ? "arm64" : "x86_64"));
  if (wrongArch.length) throw new Error(`CARRIED_WRONG_ARCH: built for another machine: ${wrongArch.slice(0, 10).join(", ")}`);
  const carried: Carried = { arch, python, packages, machO, bytes: folderBytes(out) };
  writeFileSync(path.join(out, "carried.json"), JSON.stringify(carried, null, 1));
  return carried;
}

/** Each carried file's imports of the symbols Apple's review counts as non-public, "file: symbol". */
export function privateImports(root: string, machO: string[], arch: CarriedArch): string[] {
  return machO.flatMap((file) => {
    const imports = spawnSync("nm", ["-u", "-arch", arch === "arm64" ? "arm64" : "x86_64", path.join(root, file)], { encoding: "utf8" }).stdout ?? "";
    return imports.split("\n").map((line) => line.trim()).filter((name) => APPLE_PRIVATE_SYMBOLS.includes(name)).map((name) => `${file}: ${name}`);
  });
}

/** Each carried file, text or binary, that holds a string Apple's review refuses: "file: string". */
export function refusedStrings(root: string): string[] {
  return APPLE_REFUSED_STRINGS.flatMap((refused) => {
    const found = spawnSync("grep", ["-rlaF", refused, root], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    if (found.status !== 0 && found.status !== 1) throw new Error(`CARRIED_SCAN_FAILED: grep ${refused}: ${found.stderr || found.error}`);
    return (found.stdout ?? "").split("\n").filter(Boolean).map((file) => `${path.relative(root, file)}: ${refused}`);
  });
}

/** engine/install.py's pin for the Mac's recognizer, read from it: one place for it. */
function recogniser(): string {
  const pin = /^MLX_WHISPER = "([^"]+)"$/m.exec(readFileSync(path.join(music, "engine", "install.py"), "utf8"))?.[1];
  if (!pin) throw new Error("CARRIED_NO_RECOGNISER: engine/install.py names no MLX_WHISPER");
  return pin;
}

/** Each installed package's name, version and license, from its metadata, for the licenses the site lists. */
function licences(packagesFolder: string): Carried["packages"] {
  return readdirSync(packagesFolder).filter((name) => name.endsWith(".dist-info")).map((name) => {
    const metadata = readFileSync(path.join(packagesFolder, name, "METADATA"), "utf8").split(/\r?\n\r?\n/)[0]!;
    const field = (key: string) => new RegExp(`^${key}: (.+)$`, "m").exec(metadata)?.[1]?.trim();
    const classifiers = [...metadata.matchAll(/^Classifier: License :: (.+)$/gm)].map((match) => match[1]!.split(" :: ").at(-1)!);
    const license = field("License-Expression") ?? (field("License") && field("License")!.length < 80 ? field("License") : undefined) ?? classifiers.join(", ");
    return { name: field("Name") ?? name, version: field("Version") ?? "", license: license || "unknown" };
  }).sort((one, other) => one.name.localeCompare(other.name));
}

const MACH_O = new Set([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe]);

/** Every Mach-O file (a program, library or Python extension), by its first bytes, relative to `root`. */
export function machOFiles(root: string): string[] {
  const found: string[] = [];
  const walk = (folder: string) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile() && !entry.name.endsWith(".class") && statSync(file).size >= 4) {
        const descriptor = openSync(file, "r");
        const head = Buffer.alloc(4);
        readSync(descriptor, head, 0, 4, 0);
        closeSync(descriptor);
        if (MACH_O.has(head.readUInt32BE(0))) found.push(path.relative(root, file));
      }
    }
  };
  walk(root);
  return found.sort();
}

function folderBytes(folder: string): number {
  return readdirSync(folder, { withFileTypes: true, recursive: true }).reduce((total, entry) =>
    total + (entry.isFile() ? statSync(path.join(entry.parentPath, entry.name)).size : 0), 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arch = process.argv[2];
  if (arch !== "arm64" && arch !== "x64") throw new Error("pnpm exec node scripts/carried-python.ts arm64|x64");
  const carried = buildCarriedPython(arch);
  console.log(`carried for ${arch}: Python ${carried.python}, ${carried.packages.length} packages, ${carried.machO.length} Mach-O files, ` +
    `${Math.round(carried.bytes / 1e6)} MB in ${carriedFolder(arch)}`);
}
