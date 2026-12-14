# Contributing to hubnx Music

Thanks for helping. hubnx Music is a desktop app for Mac, Windows and Linux that writes lyrics and makes full songs with vocals on the person's own computer, with [ACE-Step 1.5](https://github.com/ace-step/ACE-Step-1.5). Nothing leaves the computer, and there's no account.

## Before your first pull request

**Sign the contributor license agreement.** Before your first pull request is merged, post this comment on it: *I have read the CLA and I agree to it.* It's Apache's standard [Individual CLA](docs/cla/individual.md), with HubNX, Inc. as the party. It lets HubNX ship your work in the Mac App Store and the Microsoft Store, and offer the code under other licenses too. A bot asks for the comment and records it.

**Signing for a company?** Email the [Corporate CLA](docs/cla/corporate.md), filled in, to music@hubnx.com.

For anything larger than a fix, open an issue first, so we can agree on the approach before you spend the time.

## How it's put together

Dependencies point one way: window → main process → engine process → ACE-Step.

| Part | Where |
|---|---|
| The window (Vite, plain TypeScript) | `app/src/`. `main.ts` picks the screen; `setup-view.ts` and `studio-view.ts` are the two main screens; **every word shown is in `words.ts`**; `shared/` holds the types both sides use (`app-api.ts`, `engine-protocol.ts`) and `release-notes.ts` (what each version changes) |
| The main process (Electron) | `app/electron/`. `main.ts` (the window and its messages), `song-engine.ts` (setup and the engine's events), `library.ts` (the songs folder), `updates.ts` (updating itself), `preload.ts` (the only bridge to the window) |
| The engine (Python, in ACE-Step's environment) | `engine/music_engine/`. `protocol.py` defines the messages; `acestep_engine.py` calls ACE-Step; `song_text.py` checks the lyrics; `hearing.py` listens to each take to tell which lines were sung. `engine/install.py` sets it up once, from the ACE-Step code the app carries (`engine/ace-step.json` pins it) |
| The website (`music.hubnx.com`) | `site/`. Vite, plain TypeScript |

## Running it

You need Node 24 and [pnpm](https://pnpm.io) (never npm). The engine's tools (uv and its Python) install themselves into `local/`, which git ignores.

| What | Command |
|---|---|
| The app, on a stand-in engine that plays a short sample (any computer) | `cd app && pnpm install && pnpm dev` |
| The app with the real engine (an Apple chip, or an NVIDIA RTX 30 series card or newer) | `python3 engine/fetch_ace_step.py local/ace-step` once, then `cd app && MUSIC_REAL_ENGINE=1 pnpm dev` |
| Engine tests (a stand-in ACE-Step, no graphics card needed) | `engine/run-tests.sh` |
| App tests and type check (run the engine tests once first: the tests that drive the engine skip until they've installed uv). `pnpm test` first fails on any import cycle in `app/src`, `app/electron` or `site/src` (`app/scripts/import-cycles.mjs`): dependencies point one way | `cd app && pnpm test && pnpm typecheck` |
| The app as a person uses it (stand-in engine) | `cd app && pnpm build && pnpm exec node scripts/check-app.ts` |
| What a screen reader meets on every screen: names, Tab order, focus (after changing a screen) | `cd app && pnpm build && pnpm exec node scripts/check-accessibility.ts` |
| Every screen's layout at four window sizes, measured (after changing a screen) | `cd app && pnpm build && pnpm exec node scripts/check-layout.ts` |
| Screenshots of every screen, four sizes, light and dark, into `local/screens/` | `cd app && pnpm screens` |
| Website: dev server, tests | `cd site && pnpm dev`, `pnpm test` |

The stand-in engine can't show real quality: lyrics, tempos and languages only go wrong on a real model, so a change to the engine is checked on a real graphics card before it ships.

## Traps

- **VS Code's terminal sets `ELECTRON_RUN_AS_NODE=1`**, which makes Electron run as plain Node. `pnpm dev` and `pnpm screens` start Electron through `app/scripts/start.ts`, which removes it.
- **pnpm runs a package's install script only when `allowBuilds` lists it** (`app/pnpm-workspace.yaml`); Electron's downloads its program.
- **The window never imports `@breezystack/lamejs`** except as `import type`: LAME (LGPL) ships as its own file, loaded at run time, so it stays separate and replaceable. The build fails with `LAME_BUNDLED` if a bundle carries a copy.
- **Every file the app reads from its engine folder must be in `app/scripts/package.ts`'s filter** (`extraResources`), or a new setup fails at its very end.
- **Checks never take the screen**: they run hidden or behind other windows, muted, with input only through the page.

## How we write code

- One fact in one place: a name, a limit or a rule lives in one module that the rest import.
- Names a newcomer understands, no abbreviations. A comment says *why*, never what the next line does.
- Failures are loud: logged with a searchable event name, never swallowed.
- A test wherever a bug would be silent, named for the rule it guards.
- Words a person reads are plain and short, and live in `app/src/words.ts`.

## License

hubnx Music is free software under the [GNU Affero General Public License 3.0](LICENSE). Contributions are accepted under the contributor license agreement above.
