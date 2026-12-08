/**
 * hubnx Music's Homebrew cask, `brew install --cask hubnx/tap/hubnx-music` (docs/features/distribution.md › Decided:
 * Homebrew at launch, the app only), written from a release's Apple-chip disk image: its version and checksum, and the
 * address the website serves it at. Each release writes it into a clone of the hubnx/homebrew-tap repo, beside
 * Hub Nexus's other casks, and pushes it there.
 *
 *   pnpm exec node scripts/homebrew-cask.ts                    prints the cask for package.json's version
 *   pnpm exec node scripts/homebrew-cask.ts --write <tap>      writes it to <tap>/Casks/hubnx-music.rb
 */
import { createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { APP_ID, APP_NAME, DATA_FOLDER_NAME, WEBSITE_PAGES } from "../src/shared/app-api.ts";
import { RELEASE_FILES, RELEASE_URL } from "./release-files.ts";

const app = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const appPackage = JSON.parse(readFileSync(path.join(app, "package.json"), "utf8")) as { name: string; version: string };

/** Homebrew's token for the app: its bundle's name, lowercased, its space a hyphen. */
export const CASK_TOKEN = "hubnx-music";

/** One line Homebrew shows in `brew search` and `brew info`: no article, no app name, no platform (its style rules). */
const DESCRIPTION = "Full songs with vocals, made on your own computer";

export interface CaskRelease {
  readonly version: string;
  /** The disk image's SHA-256, as lowercase hex. */
  readonly sha256: string;
}

export function homebrewCask({ version, sha256 }: CaskRelease): string {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`HOMEBREW_CASK_VERSION: ${version} isn't x.y.z`);
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error("HOMEBREW_CASK_CHECKSUM: not a SHA-256 in lowercase hex");
  // The address keeps Homebrew's #{version}, so `brew bump` and livecheck read it; every release stays on the site.
  const url = RELEASE_URL + RELEASE_FILES["mac-arm64"]("#{version}");
  const library = (...parts: string[]) => `"~/Library/${parts.join("/")}"`;
  // The engine's models and settings (about 10 GB) go with `brew uninstall --zap`; the songs folder in Music never
  // does: it holds the person's own songs.
  const zap = [
    library("Application Support", DATA_FOLDER_NAME),
    library("Caches", APP_ID),
    library("Caches", `${APP_ID}.ShipIt`),
    library("Caches", `${appPackage.name}-updater`), // electron-updater's downloads, named after package.json's name
    library("HTTPStorages", APP_ID),
    library("Preferences", `${APP_ID}.plist`),
    library("Saved Application State", `${APP_ID}.savedState`),
  ];
  // `depends_on macos: :sonoma` is Homebrew's way to say macOS 14 or later, what the website asks for.
  return `cask "${CASK_TOKEN}" do
  version "${version}"
  sha256 "${sha256}"

  url "${url}"
  name "${APP_NAME}"
  desc "${DESCRIPTION}"
  homepage "${WEBSITE_PAGES.home}"

  livecheck do
    url "${RELEASE_URL}latest-mac.yml"
    strategy :electron_builder
  end

  auto_updates true
  depends_on arch: :arm64
  depends_on macos: :sonoma

  app "${APP_NAME}.app"

  zap trash: [
${zap.map((entry) => `    ${entry},`).join("\n")}
  ]
end
`;
}

async function sha256Of(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

async function main(): Promise<void> {
  const version = appPackage.version;
  const image = path.join(app, "..", "local", "release", "mac-arm64", RELEASE_FILES["mac-arm64"](version));
  if (!existsSync(image)) throw new Error(`HOMEBREW_CASK_NO_IMAGE: ${image}; package mac-arm64 first`);
  const cask = homebrewCask({ version, sha256: await sha256Of(image) });
  const writeAt = process.argv.indexOf("--write");
  if (writeAt < 0) return void process.stdout.write(cask);
  const tap = process.argv[writeAt + 1];
  if (!tap || !existsSync(path.join(tap, "Casks"))) throw new Error(`HOMEBREW_CASK_NO_TAP: ${tap ?? "(none given)"} has no Casks folder`);
  writeFileSync(path.join(tap, "Casks", `${CASK_TOKEN}.rb`), cask);
  console.log(`${CASK_TOKEN} ${version} written to ${path.join(tap, "Casks")}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
