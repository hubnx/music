# Songbrew: how it's built and why

What each part is, why it was chosen over the others, the models and what it all costs. The files
and the commands: `../CONTRIBUTING.md` › *How it's put together* and *Running it*. Approved with the build plan
(2026-11-02: the Apple membership and the zone; the other choices were delegated).

## The parts

| Part | Choice | Why, and what else was weighed |
|---|---|---|
| App window | Electron, with plain TypeScript and Vite inside (as `typing`), pnpm | Everything stays in TypeScript, like the other apps; Electron's ~150 MB is small next to 7.7 GB of models. ComfyUI Desktop ships the same way, Electron with uv ([Comfy-Org/desktop](https://github.com/Comfy-Org/desktop)). Tauri is smaller but adds Rust; a page in the browser (Pinokio's way) isn't an app people keep |
| Song engine | A Python process around ACE-Step 1.5 at commit `ca1e85f`, plus its open float16 fixes for older NVIDIA cards (pull requests 1352 and 1353, as the week-2 speed test did). One engine interface (make a song, cancel, report progress), ACE-Step its first model | The model switcher (*Models*): adding or removing a model touches one module |
| App ↔ engine | JSON lines over the engine's standard input and output | No open port. A local web server could be called by any web page unless guarded |
| Install | The app carries uv and ACE-Step's code (8 MB, checked against its SHA-256 when packaged: `engine/fetch_ace_step.py`), so setup no longer needs ACE-Step's copy on GitHub (Windows and Linux still fetch one package from a GitHub release: `features/first-run.md` › *Backlog*). On first open, uv installs Python and the locked packages (counted from ACE-Step's lock: 3.8 GB on Windows and 4.6 GB on Linux, mostly PyTorch for NVIDIA cards, and 0.3 GB on a Mac; Python 3.11 on NVIDIA cards from the RTX 30 series, 3.12 elsewhere, as `engine/install.py` picks), then the models from Hugging Face (7.7 GB at the pinned revisions; the 1.7B text model the engine never uses is left out, `models.py`), and the speech recognizer that checks every take, Whisper large-v3-turbo, 1.6 GB (mlx-whisper and Hugging Face's copy on Macs; openai-whisper and OpenAI's servers on NVIDIA cards: `features/lyrics.md`). Checked on 2026-11-03 on Modal's A10G from an empty folder: set up from the carried code, no 1.7B, 12 songs in 3.9–13.4 s, 17.0 GB on disk in all (Linux, whose NVIDIA packages are the largest) | A frozen all-in-one installer would pass GitHub's 2 GB limit per file with NVIDIA's libraries, and freezing breaks MLX. The same uv steps already ran on the Mac, Colab and Modal |
| Settings per computer | No planner; ACE-Step's Simple Mode (its small text model) writes lyrics, style, tempo and key from the idea. NVIDIA: ACE-Step's memory tier, with the models kept on the card from 12 GB. Mac: the sound model and its decoder in float16, 512-frame slices | The speed check on rented cards (`features/making-songs.md` › *Speed*); the blind test (*Models* › *The planner is off by default*) |
| Songs | Saved as FLAC with a small JSON beside each (idea, lyrics, seed, settings); MP3 on export | FLAC loses nothing and is what ACE-Step writes; the JSON lets *Make another take* and *remake* work |
| Updates | From 0.1.7, the app updates itself from the website (electron-updater's feeds beside the downloads, `music.hubnx.com/download/`): it checks when it opens and every six hours, downloads a newer version in the background, and installs it when the app quits, or at once from the notice's *Restart to update* (*Restart now* until 0.1.31), which waits out setup or a song (`app/electron/updates.ts`). A Mac copy that can't replace itself is told where to get the new version instead. From 0.1.32 the person can also check on demand, and each feed carries what the versions change (`app/src/shared/release-notes.ts`), shown before installing and on a new version's first open (`features/distribution.md` › *Decided*: *Updates people can see*). A release puts each version's files up before the feeds that name it (the site's release). Copies up to 0.1.6 have no updater: replaced by hand once | Free, and where the downloads already live; GitHub Releases needs the repo public |
| Website | `site/`: static pages in plain TypeScript and Vite, on S3 and CloudFront, as `typing` does; the maker line, `/about/` with the licenses, and the link rules every Hub Nexus app site follows. **The downloads are served from the site itself** (`/download/`, under CloudFront's free 1 TB a month, about 7,500 downloads); **hidden from search until the Microsoft Store's listing is live** (`features/distribution.md` › *Decided*); `/feedback/` has the feedback form, sent to Hub Nexus (`features/feedback-and-support.md`) | One way for every app site. Downloads on our own address work while the repo is private and need no second host; GitHub Releases stays the free fallback once the repo is public. Hidden while the product was, public with the Store's copy (`features/distribution.md` › *Decided*) |
| Tests | Vitest for TypeScript; pytest for the engine with a stand-in ACE-Step (as the bench's checks); real songs on Modal's Linux cards, once per version at its release, within its free credit (no paid machine for tests, decided 2026-11-12; *What it costs to run*); screenshots of every screen at every window size, light and dark (`typing`'s `pnpm screens` way) | This Mac can't run ACE-Step (Intel), so the window is built here against the stand-in engine |

**Time to a song from an idea**, where it goes and what's left: `features/making-songs.md` › *Speed*. Which file does
what: `../CONTRIBUTING.md` › *How it's put together*.

## Models

- **The planner is off by default** (blind listening test, 2026-11-01; decided with best judgment).
  Blind, the maintainer picked the song without it in one pair, the one with it in another, and couldn't
  tell in the third. Their earlier preference for it
  came from open listens with different seeds. What they liked each time was dynamics (highs and
  lows, beats and stops), and that came with either version; the planner's one repeated strength
  was pacing into the chorus. Skipping it saves 6–9 s a song on a PC and 23.5 of the M3 Pro's 75 s,
  and frees the memory 8 GB cards lack. Both versions were given the song's tempo and key, which
  app users won't type. ACE-Step's Simple Mode (`create_sample`) has its small text model write
  them, with the lyrics and style, from a one-line idea, without the slow planning of the sound,
  so the app gets them that way; the build's first blind test checks it. The planner stays one switch in the engine.
- **A model switcher, built in from the start** (decided 2026-10-31). Users never see model
  names: the app picks the best model the computer can run, and the only choice shown is where the
  song is made, *on this computer* (free) or, later, *in the cloud* (faster), plus quick or best
  where it matters. In the code, each model sits behind one engine interface, so adding or
  removing one touches one module.
- **Speed**: the models kept on the card from 12 GB and, on Macs, the sound model and its decoder in float16
  are built (*The parts* › Settings per computer; measured on rented cards); what's left, and
  what would come back with the planner: `features/making-songs.md` › *Speed*.
- **"Our own model" means styles, not a new model.** Training one from scratch takes a large GPU
  cluster and cleared music. ACE-Step learns a style (a LoRA) from a few songs (README), so our
  style packs, and musicians' styles from songs they own, run on top of it, on their own computer.
- **Other models** only where their licenses allow (YuE2's files are non-commercial: at most a
  personal-use add-on); other companies' online models only through an
  official way in, at the user's cost; neither is planned yet.

## What it costs to run

| Item | A month | Note |
|---|---|---|
| `music.hubnx.com` zone (Route 53) | $0.50 | Approved 2026-11-02 |
| Website on S3 and CloudFront | under $1 (est.) | As `typing` |
| Feedback | $0 to music | Through hubnx.com's own feedback route and mail (`features/feedback-and-support.md`) |
| Downloads from `music.hubnx.com` | $0 to about 7,500 a month | CloudFront's free 1 TB; past it, about $11 per 1,000 (`features/distribution.md` › *Backlog*) |
| Models from Hugging Face | $0 | ACE-Step's own repositories |
| Apple developer membership | $8.25 ($99 a year) | Approved 2026-11-02; HubNX, Inc., team HK389YH5KK, shared with Write |
| Windows signing | $0 | Skipped: Windows warns about a new app until enough people have run it (`features/distribution.md` › *Backlog*); the Microsoft Store signs its own copy |
| Tests on Modal | $0 | Within the free $30 a month, at a version's release only (decided 2026-12-11): one card run per version, the 8 GB check plus any measurement that version needs, about $0.50–1. The one exception is a measurement that blocks a launch and can't wait for the next release, from $5 a month, costed first, leaving $5 of the month's credit for the next release. Everything else runs on the stand-in engine on GitHub's free runners. Each run says which it is and what it should cost before a card starts, and `engine/card_runs.py` refuses any other (`engine/tests/test_card_runs.py` fails on an entrypoint that doesn't ask). Why: 65 of November's 86 card runs were feature measurements, which spent the month's credit in two days. **From 2026-12-18 Google Colab comes first, Modal the fallback**: a plan already paid for gives 2,000 Colab compute units a month, and Google's Colab CLI (`colab run --gpu T4\|L4\|A100\|H100 <script>`) runs a script on a fresh NVIDIA machine and releases it. Only this public repo's code at a tag and public models go there: never a key, a private file or Drive, and never Colab's AI features. Units an hour per card aren't published; measured 2026-12-18 by `colab usage` during a run: **T4 1.32 an hour** (16 GB card, 2 CPUs, 12 GB memory), **L4 2.73 an hour** (24 GB card, 12 CPUs, 52 GB memory, the one for song tests), each machine ready in about 5 seconds with torch and CUDA installed and `git clone` of this repo in about a second; A100 and H100 answered HTTP 503 that day |
| The website's access log, which counts downloads | under $0.10 (est.) | S3's storage and writes only: CloudFront charges nothing to deliver it, and each file is deleted after 14 days. Approved 2026-11-12 (`features/distribution.md` › *Downloads counted*) |
| Tests on GitHub's machines | $0 | Ubuntu and Windows within the free 2,000 minutes a month (a Windows minute counts twice); the organization's $0 spending limit stops a run past them. No paid test machine (decided 2026-11-12) |
| **In all** | **about $10** | $1.50 without the Apple membership |

## Backlog

| What | Costs | Goes when |
|---|---|---|
| B's own budget (`music-monthly`, $5, in the `music-site` stack since 2026-11-19) reads $0 until the `Project` cost tag is activated for billing; the account-wide $10 alarm covers it meanwhile | Music's own spend goes unwatched by its own alarm | The management account activates the tag (asked for); the budget is checked once the tag is active |
| The engine run outside the app (a script calling `engine/` without the app's setup) downloads the 1.7B text model the app leaves out, 3.5 GB, because ACE-Step's loader looks for it (a power user's measurements, 2026-11-10) | A surprise download for anyone scripting the engine | A `models.leave_out_unused_text_models(text_model)` call in `AceStepEngine.__init__` before `initialize_service`: ACE-Step's `MAIN_MODEL_COMPONENTS` lists the 1.7B, and `download_missing_models`, which only the app's setup calls, is where it's removed today |
| The lyric timing pass runs all 24 of the sound model's layers, about 20 s on an M3 Pro: ACE-Step's early exit after layer 6 is a no-op at `ca1e85f` (`max_needed_layer` computed, never read) | 20 s before a song's lines light up, and in every later check of a take | A patch carried like the float16 fixes, measured on a rented card first |
