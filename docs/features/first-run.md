# First run, setup and updates

How it's built: `../architecture.md` › *The parts* (Install,
Updates).

## What the person needs

From the download to a first song with no surprises: know what will be downloaded and how long it
takes, never be asked for a password or a security exception, and stay up to date without thinking
about it.

## How rivals do it

- Every closed app with vocals wants an account first, 4–7 actions before a song.
- Local apps lose people at setup: failed installs top their complaints (LocalMusic #1 and #4;
  Pinokio's empty songs). The free Windows ones (ACE-Step Studio, YuE2 Studio) install in one click
  and update themselves; Ohm Studio opens on a demo project before any download, and its download can
  be paused, checked and removed.
- Comfy Desktop says "Recommended for your hardware", checks the disk before a download and can roll
  back to a snapshot; Pinokio reuses models already on the disk; ACE-Step Studio names a card the build
  can't run before a song is lost. The studios and Comfy Desktop pre-tick usage statistics.

## Decided

| Decision | When | Why |
|---|---|---|
| The app checks the computer first and stops with plain words where it can't make songs (an Intel Mac; an NVIDIA card older than the RTX 30 series on Windows), with a link to which computers work | 2026-11-03 | A setup that fails after a 14 GB download is the worst first hour |
| An NVIDIA card whose driver is too old is told apart from no card: "update the NVIDIA driver to version 570 or later, then try again" (`nvidia_driver_unusable`). Setup refuses, before any download, a driver older than CUDA 12.0's (525 on Linux, 527 on Windows) and one too old to name its card (`install.py`, through `music_engine/nvidia.py`); from there to 570 setup goes ahead, and the engine says so if PyTorch can't reach the card (`acestep_engine.py` › `read_computer`) | 0.1.20, with Linux; the setup check 0.1.21 (review) | Linux distributions keep older drivers than Windows Update does; "no NVIDIA card" would send someone who has one away. 570 is CUDA 12.8's, the PyTorch build ACE-Step pins; NVIDIA's minor version compatibility lets CUDA 12.8 run on any CUDA 12 driver for most work, untried here, so those aren't refused |
| Setup carries ACE-Step's code, installs Python and its packages with uv, then the models from Hugging Face (ModelScope if it can't be reached), resuming a dropped download | 2026-11-03 | `../architecture.md` › *The parts* › Install |
| ACE-Step's models and code are fetched by its organization's new name, ACE-Music, on Hugging Face and GitHub; ACE-Step's own downloader, the unpinned fallback, is sent there too (`music_engine/models.py` › `ACE_STEP_ORGANISATION`), and ModelScope, which has only the old name, keeps it. Nothing downloads again: the files land in the same folders | 0.1.48 (2026-11-30) | Both sites renamed `ace-step` to ACE-Music by 11-29 (the beta posts' watch broke on it). The old names redirect, checked at the pinned revisions with huggingface_hub 0.36.0 and the archive's SHA-256, but anyone may claim them; on Hugging Face ACE-Step's fallback would then fetch their newest model and, as ACE-Step loads models with `trust_remote_code`, run its code (the *model namespace reuse* attack). Guarded by `test_hugging_face_is_never_asked_for_ace_steps_old_name` |
| uv waits 300 seconds for a stalled download, not its own 30 (`install.py` › `UV_HTTP_TIMEOUT_SECONDS`, the app's `uv run` too); the models' downloads keep huggingface_hub's own way, 5 tries each resuming where the last stopped | 0.1.48 (2026-11-30) | Remiqora's setup stopped on slow connections from one stalled file of its packages (its issue #80, fixed in its 0.7.1, read at the Monday pass); ours used uv's default and would have failed the same way, with torch's few gigabytes among the files |
| Setup also installs the speech recognizer that checks every take and downloads its weights, 1.6 GB, with the models: about 10 GB on a Mac, 14 GB on Windows and on Linux, whose packages are 0.8 GB bigger (NVIDIA's libraries come as packages of their own there; `engine/count_download.py`, 2026-11-11; the app's figures: `app-api.ts` › `DOWNLOAD_GIGABYTES`). **On disk, unpacked: 18.6 GB on NVIDIA** (`engine/check_memory.py`, an L4, 2026-11-17): models 9.3 GB (the sound model 4.79, the recognizer 1.62, the 0.6B text model 1.37, Qwen3-Embedding 1.21, the decoder 0.34) and packages about 9 (NVIDIA's libraries 4.59, torch 1.79, flash-attention 1.00, triton 0.67); little can go (flash-attention only if songs stay as fast, a smaller recognizer misses skipped lines), so no lighter default | 0.1.14; Linux 2026-11-11; on disk 2026-11-17 | `lyrics.md` › *Decided*; one download at setup rather than a surprise later (`privacy-and-rights.md`) |
| A copy set up by an older version finishes its setup at the next open: `engine.json` records the ACE-Step archive's hash and the recognizer's package, and when either isn't what this version carries, setup runs again (install.py skips what's done) before the engine starts, on the setup screen | 0.1.15 | The recognizer came in 0.1.14 and a copy set up before it had no way to get its package, so no line would ever be marked; the same path carries a new ACE-Step commit |
| **Example songs to hear first**: six songs Songbrew made on a rented card (pop, an acoustic ballad, rock, Latin pop sung in Spanish, a birthday song through the occasion's line, piano with no singing), each the take that sang the most of its three, play on the home page above the downloads and under the setup card, streamed from the site only when pressed (one player, one song at a time) | 0.1.26 | Setup is where local apps lose people; Stable Audio's landing page and Ohm Studio's demo project prove a product before any download, and store reviewers without a suitable computer hear it work. Streamed, not carried: setup needs the internet anyway, and the app stays its size; the content policy lets only the examples' folder play (`app-api.ts` › `EXAMPLES_URL`), and the privacy page says so. Of eight ideas made, three sang lyrics the engine's own check refused (repetitive, one in French for an English idea) and hip-hop and the birthday song left too little heard to judge: only songs that passed every check are shown (`engine/example_songs.py`); the birthday song, made again with 0.1.26's four writings, passed (the setup screen lists it from 0.1.27) |
| Signed with HubNX's Developer ID and notarized, so a Mac opens it with no warning | 0.1.6, 2026-11-04 | The maintainer's laptop: unsigned, macOS blocks the app |
| The studio is usable while the models load (about a minute at each open on an M3 Pro): *Make song* says *Getting ready…* until they're in | 0.1.8 | The laptop test: 47–68 s of loading before a song could start |
| The app updates itself from the website: it checks at open and every six hours, downloads in the background, installs on quit or from the notice's *Restart to update* (*Restart now* until 0.1.31), which waits out setup, a song or its lyric timing | 0.1.7–0.1.8 | Later fixes reach people without a second download; checked end to end on a Mac (`app/scripts/check-update.ts`) |
| A Mac copy that can't replace itself (inside its disk image, moved aside by macOS) is offered once to move to Applications; declined, it's told of each new version with a download button. Asked before setup or the models start, so moving, which quits and reopens the app, cuts nothing short | 0.1.8; asked first 0.1.22 | Squirrel would otherwise ask for an administrator's password at every check. The maintainer's laptop (0.1.20, 2026-11-11) saw the question over a setup already resuming behind it |

## Next

- **The first song sooner** (an idea of 2026-11-12 that no rival has yet; small,
  no card needed): setup downloads the music models first and the recognizer's weights after (about 1.6 GB, about
  2 minutes at 100 Mbps), so the first song can be made while they come; its lines are checked once they arrive.
  **Tried 2026-12-20 and not taken**: holding hearings and line fixes in the engine's queue until the weights came took
  802 lines, and its review found a half-downloaded Apple snapshot that a retry offline could pass as complete, a
  Whisper file left half-written by an older version that downloads again inside a song's hearing, a stalled download
  with no deadline (hearings and fixes held for good), a held fix overtaken by a later one, and a renamed song's held
  hearing opening the old file, all to save about 2 minutes once. Waits for a recognizer download that can be stopped
  and resumed (with a deadline), or for evidence that people quit in those 2 minutes.
- **Setup through a slow, stalling connection, checked** (2026-11-30, after the uv wait above was found by reading a rival's fix, not by a check): on GitHub's Ubuntu once the repo is public (free minutes), the `.deb`'s setup run with the connection slowed and paused by `tc netem` (a 40-second pause mid-download among them), to the end; the release workflow's job, no card needed as setup stops after the packages there.
- **Your computer's speed, before the download** (small): "On this RTX 4070, a 3-minute song takes about 20
  seconds", from the cards measured, so a long wait never looks stuck.

## Later

- An update screen that says what will download and why, and a one-press "go back to the last
  version" (Comfy Desktop's snapshots); reuse an ACE-Step model folder found on the disk (Pinokio,
  ComfyUI) when its files match; older NVIDIA cards on Windows, then AMD, once a free machine or a user
  with such a card can try the fixes (*Backlog*).

## Backlog

| What | Costs | Goes when |
|---|---|---|
| On Windows, setup refuses NVIDIA cards older than the RTX 30 series (no bfloat16; `install.py` › `OlderNvidiaCard`, review 2026-11-03): their fixes are tried on Linux only, and without them every song with lyrics would be silent | RTX 20, GTX 16 and GTX 10 owners can't use it on Windows; the site and the app say so | Trying the fixes where it costs nothing (no free machine has such a card; a beta user with one could), then lifting the limit |
| Windows and Linux setups fetch one package, flash-attn, from a community member's GitHub release (`sdbds/flash-attention-for-windows` and `mjun0812/flash-attention-prebuild-wheels`, as ACE-Step's lock names them; Linux only on cards of the RTX 30 series or newer, which get Python 3.11) | If a release is taken down, every setup on that system fails (`packages_failed`) | A copy on our site, with the lock's address pointed at it (its hash stays the same) |
| A new ACE-Step commit's code and packages land beside the old ones at the next setup (`install.py` › `code`), and the old stay | Disk: the packages are 3.8 GB on Windows, 4.6 GB on Linux, 0.3 GB on a Mac, per commit | Removing the trees `engine.json` doesn't name once setup ends, before the first update that changes ACE-Step's commit |
| A full disk reads as a stopped download or a failed install | The wrong advice: "check your internet connection" | Recognize "no space left" (ENOSPC) in `install.py` and the engine, with words of its own |
| On first open the app moves the default songs folder, Music › Songbrew or Music › Song Maker, to Music › hubnx Music (0.1.45; `app/electron/renamed-folders.ts`, `paths.ts`, `src/whats-new-view.ts` › `openRenameNote`) | Code kept only for copies from before the renames (a test install's *Song Maker* data folder is no longer moved, since 2026-12-20) | The songs folder's move and the note, once few copies older than 0.1.45 remain (the downloads count and the updates' feed show it), months after launch |
| A Mac copy that can't replace itself (opened from its disk image, moved aside by macOS, or in a folder its user can't write to) doesn't update: Squirrel would ask for an administrator's password at every check (review, 2026-11-04) | Offered once to move to Applications (`app/electron/applications-folder.ts`); declined, told of each new version with a download button | Nothing more, unless the beta shows people declining and staying behind |
| Updates are checked end to end on a Mac (`app/scripts/check-update.ts`) and for Linux's AppImage (`check-appimage-update.ts` on GitHub's Ubuntu, 2026-11-12: `distribution.md` › *Linux*); Windows' installer updates by electron-updater's usual way, untried here | A Windows copy could stay on its version unseen | The same check on GitHub's free Windows machine, an older and a newer installer, the newer served there, as Linux's runs on Ubuntu |
| The app quits with its window, the Mac too | Different from most Mac apps | The engine freeing its memory while the window is closed |
