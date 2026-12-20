// The window's pages, loaded from files by Electron, hence the relative base.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { LAME_FILE } from "./src/audio-files.ts";
import { PHONE_MANIFEST } from "./electron/phone-server.ts";
import { EXAMPLES_URL } from "./src/shared/app-api.ts";
import { noticesCollector } from "./scripts/notices-collector.ts";

// A name only LAME's code carries; minifying keeps property names.
const LAME_SIGNATURE = "LAME_MAXMP3BUFFER";

/**
 * LAME (LGPL-3.0, through lamejs) goes beside the window's files as its own file, unchanged, with its
 * license: the MP3 worker loads it at run time, so it stays separate and replaceable, as LAME's license
 * note asks ("Link to LAME as separate jar"). The build fails if
 * any bundle carries a copy, which a plain import would bring back.
 */
function lameAsItsOwnFile(): Plugin {
  const lame = new URL("node_modules/@breezystack/lamejs/", import.meta.url);
  return {
    name: "lame-as-its-own-file",
    enforce: "post",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: LAME_FILE, source: readFileSync(new URL("dist/lamejs.js", lame)) });
      this.emitFile({ type: "asset", fileName: path.posix.join(path.posix.dirname(LAME_FILE), "LICENSE"), source: readFileSync(new URL("LICENSE", lame)) });
    },
    writeBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.fileName === LAME_FILE) continue;
        const text = file.type === "chunk" ? file.code : typeof file.source === "string" ? file.source : Buffer.from(file.source).toString("latin1");
        if (text.includes(LAME_SIGNATURE)) this.error(`LAME_BUNDLED: ${file.fileName} carries a copy of LAME; load it from ${LAME_FILE} instead (mp3-worker.ts)`);
      }
    },
  };
}

/** The content policy's one outside address, the example songs' folder, from its one place (app-api.ts). */
function examplesInContentPolicy(): Plugin {
  return { name: "examples-in-content-policy", transformIndexHtml: (html) => html.replace("%EXAMPLES_URL%", EXAMPLES_URL) };
}

export default defineConfig({
  root: "src",
  base: "./",
  plugins: [lameAsItsOwnFile(), examplesInContentPolicy(), noticesCollector("window", fileURLToPath(new URL("dist", import.meta.url)))],
  build: {
    outDir: "../dist/renderer",
    emptyOutDir: true,
    // Two pages: the window, and the page Send to your phone serves, whose files the manifest names, so the server
    // serves those and no others (electron/phone-server.ts › phonePage).
    rollupOptions: { input: { window: fileURLToPath(new URL("src/index.html", import.meta.url)), phone: fileURLToPath(new URL("src/phone/index.html", import.meta.url)) } },
    manifest: PHONE_MANIFEST,
  },
  // The watchdog first: a test worker whose vitest died ends itself (tests/helpers/orphan-watchdog.ts says why).
  test: { root: ".", include: ["tests/**/*.test.ts", "electron/**/*.test.ts"], setupFiles: ["tests/helpers/orphan-watchdog.ts"],
    // 20 s, not vitest's 5: tests run under taskpolicy -b and a busy Mac (load 15-24) slows them; a test of a deadline keeps its own.
    testTimeout: 20_000 },
});
