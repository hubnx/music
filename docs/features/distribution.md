# Getting the app: downloads and the stores

## What the person needs

To get the app from a place they trust, open it with no warning, and find it where they look for
apps: the website, the Microsoft Store, the Mac App Store.

## How rivals do it

SongForge and Ohm Studio are in the Mac App Store, reviewed by Apple and opened with no warning. The
free Windows apps (ACE-Step Studio, YuE2 Studio) come from GitHub with a one-click installer. Song
Creator Pro, from itch.io, "won't open until Defender allows it". Two local apps vanished from their
stores: LocalMusic AI from the App Store, rAIdio.bot from Steam.
Song Peak reached the Mac App Store on 2026-10-29 (free with ads); Song Creator Pro is in
the Microsoft Store with a free trial, the only local song app there. Interface languages: SongForge 14,
Remiqora 20, Flow 76; ours English.

## Decided

| Decision | When | Why |
|---|---|---|
| Free, with no caps; money later and beside the app, never a limit inside it | 2026-10-31 | Popular first, money later |
| **Downloads from the site itself** (`music.hubnx.com/download/`), each computer offered its file | 2026-11-03 | Works while the repo is private, with no second host (`../architecture.md` › *The parts* › Website) |
| **The Microsoft Store's copy first on the site's Windows card** since its listing went live (https://apps.microsoft.com/detail/9NRK3273LC0F, 2026-11-12), the installer under it with its warning tip; the Mac card keeps the `.dmg` first, the App Store's copy under it once approved | 2026-11-12, once the Store's copy was made public from its certification | A Store install skips SmartScreen's warning, which the unsigned installer gets (*Backlog*). The `.dmg` is notarized, so it opens without one, and updates itself within hours, where a store copy waits for a review |
| **The site in search from the same day**, by the site's one switch (`site/src/site.ts` › `MICROSOFT_STORE_LIVE`, which also leads the Windows card with the Store; `INDEXED` follows it): the noindex gone, the sitemap in robots.txt, and each release's changed pages announced through IndexNow (`site/src/announce.ts`, hubnx's pattern: Bing, whose index feeds Copilot, Yandex, Seznam, Naver), after the live checks pass, which then check the listing answers. **On since 2026-11-12, 23:36 PST**, when the listing went live, about an hour after 0.1.30 was sent; its pages announced to IndexNow | 2026-11-12 | Once the Store shows Songbrew to anyone, a hidden site only means a search for it finds the Store's page and not ours, and a new subdomain takes months to rank. The site never says Songbrew is open source or links its private repo before launch |
| **No TestFlight**: the Mac App Store's copy goes to Apple's review and is released once approved, from 0.1.30 (*Send the log*) | 2026-11-12 | The beta's Mac users run the same code on Apple chips a week before, from the site's `.dmg`. What only the store's copy adds, the sandbox and the Python it carries, is checked first on an Intel copy run sandboxed on this Mac, then by Apple's review. A second setup of about 9 GB is more than testers would do |
| **Each new store version sent by the release itself**, through each store's own web API, by a script of ours on Node's own `fetch` and `crypto`: no msstore, altool, fastlane or Transporter. Microsoft: a submission made from the last one, the new `.msix` swapped in, its zip uploaded where the API says, committed, its status followed; it needs Songbrew's own Entra app with the **Manager** role (Microsoft's API docs), after the first submission was made by hand (0.1.30's). Apple: the `.pkg` through the Build Uploads API (App Store Connect API 4.1, `uti` `com.apple.pkg`), then the version, its *What's New*, the build and the review submission, released once approved; it needs a team key of its own, *Songbrew release*, with the **App Manager** role, as a Developer key uploads but doesn't submit. A team key reaches every app of the team whatever its role (Apple's *Creating API Keys*), so the script refuses any app but Songbrew's (`9NRK3273LC0F`, `com.hubnx.music`); each key is Songbrew's alone so it can be revoked alone, and both secrets stay on this Mac (mode 600, never in git or GitHub). Approved 2026-11-12; if this Mac's permission check still refuses an upload, it goes to the maintainer. Each store's first version stays by hand | 2026-11-12, on the question whether publishing is automatic | Going live is already automatic in both stores (published or released once approved), and their copies update themselves; sending each version is not, which is an owner step per version in each store, for the life of the app. Microsoft's own CLI was stopped by this Mac's permission check as code from outside (2026-11-12); the stores' APIs need none: each is a few web requests |
| **Updates people can see**, from 0.1.32: *Check for updates* in Settings › *About* (and, on a Mac, the app menu's *Check for Updates…*, which opens it there); a found version's notice with *What's new*, the lines of every version after this copy's, before it installs (*Restart to update*, which still waits out setup and songs); and *What's new* once, on a new version's first open, the lines of every version since the one this copy last opened (never on a fresh install, nor beside the first week's check-in). One notes file, `app/src/shared/release-notes.ts`, 1–4 lines a version, which the packaging refuses a release without and the updates' feeds (its last 10 versions), the stores' *What's new* and GitHub's Releases read too. The download stays automatic and installs at quit; no off switch, channels or skipping. A store copy's *About* says its store updates it: the Microsoft Store's with a button to its page, the Mac App Store's with none, and no menu item (2.4.5(vii): updates through the Mac App Store only) | 2026-11-13 | Among rivals, VS Code's notes after every update drew searches for how to stop them, so ours are short, shown once and closed in one click; updates that broke installs or looped are why the install waits for the person. Testers who see their report fixed keep testing, and a store copy updates silently, so its first open is its only news |
| The Mac app is signed with HubNX's Developer ID and notarized; the Windows installer is unsigned for now | 0.1.6, 2026-11-04 | macOS blocks an unsigned app; Windows only warns (*Backlog*) |
| **The stores: the Microsoft Store first, then the Mac App Store**, each copy its own build (*The store copies*) | 2026-11-05 | Where people look for apps, and reviewed, so trusted |
| **Linux before launch**: an AppImage that updates itself and a `.deb`, from the site, for 64-bit PCs with an NVIDIA RTX 30 series card or newer, 8 GB of its own memory and NVIDIA's driver 570 or later (*Linux* below). Flathub and the Snap Store after launch, if Linux users ask | 2026-11-11 (put off on 11-05) | The people likeliest to star an open local AI app often run Linux on NVIDIA cards; the engine already runs there (every song test on Modal is Linux); no store, account, signing or fee, so no owner steps |
| **Homebrew at launch, the app only**: a cask in a tap of our own (`hubnx/homebrew-tap`, Hub Nexus's, beside Write's cask: `brew tap hubnx/tap && brew trust hubnx/tap && brew install --cask hubnx/tap/hubnx-music`, as Homebrew 7 loads nothing from an untrusted tap; the token Homebrew gives "hubnx Music.app"; renamed 2026-11-20 before any `songbrew` cask was published), its version and checksum set by each release (`app/scripts/homebrew-cask.ts`, from the Apple-chip disk image; Homebrew's style, strict audit and livecheck pass on it, 2026-11-30), its zap removing the engine's data but never the songs in Music; agreed with the tap's owner, hubnx editor, 2026-11-30: each release commits only that file, after `git pull --rebase`, and leaves `cask_renames.json` to the editor, `auto_updates true` so Homebrew leaves updating to the app, Apple chips and macOS 14 or later only; Homebrew's own list (`brew install --cask hubnx-music`) once the public repo has 225 stars. **No command-line tool yet**: one comes with the local API, planned for later, as a small `songbrew` command inside the app that the cask links, never a second install of the engine. On Windows, the Store listing already makes the app installable from `winget`'s Store source | 2026-11-11 | Homebrew is where developers install Mac apps, the same people the bet's go/stop check counts (GitHub stars). Homebrew's own list takes a cask its maker submits only at 90 forks, 90 watchers or 225 stars, and from 2026-09-01 only signed, notarized apps, which ours is ([Package Acceptance Policy](https://docs.brew.sh/Package-Acceptance-Policy), [Acceptable Casks](https://docs.brew.sh/Acceptable-Casks)); a tap needs no one's approval. At launch, beside the public repo that the developers it reaches look for. A command line needs the engine's 10 GB setup, which the app owns: a second way to install it would be a second setup to keep working, for one power user so far |

## The store copies

- **Microsoft**: an MSIX (electron-builder's `appx`, `pnpm package win-store`) with Partner Center's identity
  (`app/electron/microsoft-store.ts` › `MICROSOFT_STORE_IDENTITY`), which the Store signs and
  updates, so a store copy skips the updater (`process.windowsStore`). electron-builder packs one only on
  Windows, so GitHub's Windows machine makes it (`.github/workflows/windows-store.yml`, Write's pattern), with
  logos drawn at every size Windows shows them (`app/scripts/render-icons.ts` › `build-resources/appx/`).
  Setup's downloads are described for policy 10.2.2. **Checked on GitHub's free Windows machine**
  (no paid machine for tests): the workflow installs a test-signed copy
  (never the Store's), starts it from Start (`shell:AppsFolder\HubNexus.Songbrew_mp5mczvkr443g!Songbrew`)
  and sees its window and setup screen, then takes Microsoft's pictures from the songs made on Modal,
  in about 10 minutes a run.
  **Its data folder is the package's own** (from 0.1.48, `app/electron/microsoft-store.ts`):
  `%LOCALAPPDATA%\Packages\HubNexus.Songbrew_mp5mczvkr443g\LocalCache\Local\Songbrew`. Windows redirects a packaged
  app's writes under AppData into that LocalCache, so uv's link from Python's minor version to its patch folder named
  the path asked for, which doesn't exist, and every Store copy's setup stopped at uv's Python step (the first report,
  2026-11-22; uv issue #19622). Nothing redirects the package's own folder, so uv's links
  and its cache's hard links into the environment are ordinary ones there (no `UV_LINK_MODE=copy`). An earlier copy's
  unfinished setup stays in the redirected `LocalCache\Roaming\Songbrew`, never read; Windows removes it with the app.
  **Setup's gate, before every Store release:** the workflow starts the installed copy again through Windows'
  activation manager, so it has its package's identity, with Chromium's debugging port, and presses Set up
  (`app/scripts/check-store-setup.ts`): setup must get past uv's Python to install.py refusing the machine, and the run
  keeps where the files landed (`local-cache.txt`, uv's link and its target) and the logs. `-f from-release=true`
  runs only that install and gate on a package `store-packages` already holds, building nothing.
  That machine has no graphics card, so the rest of setup and a song inside the package, where long paths are the
  risk, are first tried by Microsoft's review and the Store's first users: the copy is
  public from its first certification (decided 2026-11-12). Its feedback details name the
  copy, so a report from inside the package is told apart. The reviewers' video is
  https://music.hubnx.com/video/songbrew-demo.mp4 (`engine/demo_video.py`: the Linux package on a Modal card, the
  same app, filmed and cut with every speed-up captioned, within Modal's free credit; the site's deploy publishes
  it).
  **Long paths, measured 2026-11-26** (from the Mac copy's
  carried packages, the nearest set kept here; Windows' CUDA files are unmeasured): the Store folder's prefix to `site-packages` is 155 characters with a 10-character user name (the
  site copy's is 99), which leaves 104 under Windows' 259, or 94 with a 20-character name. Every file a song loads fits:
  torch's longest `.py` is 91, ACE-Step's code 74. In the data folder ACE-Step's models are 45 and the recognizers'
  Hugging Face files up to 147, which huggingface_hub 0.36 prefixes with `\\?\` itself past 255,
  and uv writes through Rust's std, which does the same. Over 94: 54 files nothing here imports (modelscope's vision
  models and datasets, diffusers' deprecated pipelines, pkg_resources' tests, gradio's fonts), and `.pyc` caches that
  Python skips writing, which only slows those modules' first import. Chromium's `Code Cache` entries (163 relative)
  only miss the cache. So 0.1.48 needs no change for long paths. The gate still proves only uv's
  Python.
- **Mac**: its own sandboxed build, with the download's bundle ID `com.hubnx.music` (Write does the
  same), signed with *Apple Distribution*, without Squirrel (`process.mas`). It carries Python and its
  packages inside, signed, since Apple refuses apps that download code (2.4.5(iv), 2.5.2) or update
  themselves (2.4.5(vii)): only the models download; its setup screen says about 9 GB (the models 7.7
  and the recognizer 1.6), `app-api.ts` › `DOWNLOAD_GIGABYTES.macAppStore`, picked by `process.mas`.
  - **What it carries** (`app/scripts/carried-python.ts`, measured 2026-11-13): uv's CPython 3.12.16 for
    Apple chips (the one a website copy's setup gets), ACE-Step's 127 locked packages and the recognizer,
    installed from arm64 wheels on this Intel Mac, and ACE-Step's code unpacked: 1.6 GB on disk (torch 0.4,
    MLX 0.14, llvmlite 0.12), 312 programs and libraries, each signed (`package.ts` › `signCarried`, as the
    signer would also sign every compiled Python file). Kept exactly as setup installs them, with only
    Python's own tests, Tk, IDLE and headers dropped: nothing here can run an Apple-chip build to prove a
    trimmed copy (ACE-Step turns torch.compile off on Macs, so the headers aren't needed). Bytecode is
    compiled by hash, as the sealed app takes no writes; `install.py --carried` only checks the computer.
    The `.pkg` people download is 600 MB (built and verified 2026-11-13: installer and app signatures, the
    profile, macOS 14, no export questions, each carried program sandboxed and inherited). The first store
    version is 0.1.33 build `20261114.0028` (App Store Connect shows `20261114.28`: it drops leading zeros, and
    the day first keeps the order), from a520bf7, a commit after the website's `v0.1.33`: it adds only
    setup's own step list, which website copies show unchanged (build `20261113.2339`, from `v0.1.33`, went up
    first and isn't the one to pick).
  - **Checked in the sandbox on this Mac** (`app/scripts/check-sandbox.ts`, passed 2026-11-13): the Intel
    copy, signed for this Mac under `com.hubnx.music.check`, starts with its data in its container, writes
    into the person's own Music › Songbrew (the container's link), its carried Python starts there, loads its
    native modules and writes there too but is refused the Desktop, setup refuses an Intel Mac cleanly, and
    About says the App Store updates it. Apple's review, then its first users, find what only an Apple chip
    shows (no TestFlight: *Decided*).
  - **Licenses it carries** (audited 2026-11-19 from `carried.json`, every package's license files, every bundled
    library, and the window's production packages). Each copyleft part is its own file, loaded at run time,
    unmodified and replaceable.
    - **LGPL, five parts.**
      - Electron's own FFmpeg (`libffmpeg.dylib`, LGPL-2.1), as in every Electron app; Windows' copy carries it too.
      - LAME through `@breezystack/lamejs` 1.2.7 (LGPL-3.0, the MP3 worker's own file; in every copy).
      - soundfile's libsndfile (LGPL-2.1).
      - SciPy's `libquadmath` (LGPL-2.1-or-later).
      - frozendict (LGPL-3.0, pure Python), needed by einx, which vector-quantize-pytorch needs, which ACE-Step
        needs.
    - **GPL with an exception:** SciPy's GCC runtime (`libgfortran`, `libgcc_s`: GPL-3.0 with the GCC Runtime
      Library Exception).
    - **MPL-2.0, file-level:** certifi, tqdm, mediabunny (the window), and the Mozilla root certificates inside
      grpcio.
    - **Permissive needing a notice:** FreeType in Pillow (used under its FreeType license, which asks for credit).
    - **License files to supply:** sentencepiece's wheel carries no license file (Apache-2.0), and torchao's
      metadata names none (BSD-3-Clause in its file).
    - **Not carried:**
      - GNU readline or gdbm: uv's CPython links macOS's own libedit and ncurses.
      - FFmpeg for torchcodec: it uses the system's FFmpeg, and the sandbox has none.
    - Windows' Store copy carries only Electron and the window. Its Python packages are fetched from PyPI on
      the person's computer at setup.
    - The site's licenses page names each, with a source link (live 2026-11-19).
  - Songs go to Music › Songbrew through the sandbox's Music-folder entitlement; a folder picked instead
    is kept by a security-scoped bookmark (`app/electron/main.ts`; a stale one falls back to Music ›
    Songbrew), and the engine starts again to reach it, as a process of the app's sandbox takes the app's
    reach of folders when it starts (review, 2026-11-13; refused while a song or the models' load is under
    way). `ITSAppUsesNonExemptEncryption` is NO and macOS 14 the minimum, set in the `mac` block, where
    electron-builder reads them.
  - **The microphone, when the studio records** (the studio's plan, Phase 3; read 2026-11-19):
    every copy needs it declared, or the microphone fails silently.
    - The store's copy: `com.apple.security.device.audio-input` in `entitlements.mas.plist`.
    - The website's copy: the same entitlement, in an entitlements file of its own. That copy runs under the
      hardened runtime with electron-builder's defaults, which carry no audio input, so macOS refuses it with no
      prompt.
    - Both Mac copies: `NSMicrophoneUsageDescription` in `extendInfo`, and access asked only on the person's press.
    - Microsoft's: `microphone` in `appx.capabilities` (`app/scripts/package.ts`).
    - Not added while Apple's first review is pending.
- **Mac signing** (checked 2026-11-05): *Apple Distribution* and *3rd Party Mac Developer Installer*,
  team HK389YH5KK, in this Mac's login keychain to 2027-11-05 (made for Write, team-wide); the
  provisioning profile kept on that Mac, out of git.
  The upload is the release's, with the team key *Songbrew release* (*Decided*: each new store version);
  D7CYG6GV99 only notarizes.
- **Review, 2026-12-03** (the Thursday pass; what's in progress is both stores' first working copy):
  - **Where it stands:** Microsoft published 0.1.48 on 12-02, the first Store copy whose setup gets past uv's Python;
    the Mac App Store's 0.1.48 is in Apple's review since 12-02 15:04 PT, with the songs folder at its real path.
  - **What no check has shown:** a whole setup and a song from either store copy. Microsoft's gate stops where
    GitHub's machine has no NVIDIA card, and the sandbox check runs the Intel copy, which refuses setup. So the first
    real proof is a person, or Apple's reviewer on an Apple chip, and the app tells us nothing unless they send a
    report. The recognizer on an Apple chip is unseen too.
  - **Edge cases still open:** a Windows person with both the site's copy and the Store's has two data folders (the Store's is the
    package's own since 0.1.48), so setup's models, about 9 GB, twice; a Mac person who picks another songs folder in
    the store copy keeps it only through the security-scoped bookmark, which only the sandbox check exercises.
  - **Better option weighed:** the Store copy could carry its own Python, as the Mac App Store's does, rather than
    rely on uv inside a package. Not now: 0.1.48 got past the link, and carrying Python adds the engine's
    packages to the Store's download (the Mac App Store's copy carries 1.6 GB of them). It stays the fallback if a report shows setup failing after Python.
  - **Next:** the first Store report or review, read at each Monday and Thursday pass; Apple's verdict, watched.

## Linux

Decided 2026-11-11 (Linux before launch), built in `app/scripts/package.ts` › `linux`.

- **Two files, one card on the site**: the AppImage is the button (any distribution, nothing to install,
  updates itself); the `.deb`, for Ubuntu and Debian, is the link under it, installed and listed as their
  other apps are. Hub Nexus's Write ships the same two.
- **Built on this Mac with the other packages**: Linux's parts are prebuilt programs (Electron's, uv's),
  nothing is compiled, so where it's built changes nothing, and a release stays one procedure.
- **The AppImage** runs on the AppImage project's static runtime (electron-builder's `toolsets.appimage`
  1.0.3, which it still calls a beta): it opens without libfuse2, which Ubuntu 22.04 and later don't
  install. Where Ubuntu 24.04 forbids Chromium's sandbox (unprivileged user namespaces, AppArmor), its
  launcher starts the app without it; the window only ever shows the app's own pages.
- **The `.deb`** installs electron-builder's AppArmor profile, which keeps the sandbox on Ubuntu 24.04.
  It depends on ALSA's library as `libasound2t64 | libasound2`: given the bare old name, apt took OSS's
  stand-in, which lacks what Electron calls, and the app couldn't start (the Linux check, 2026-11-11).
- **Updates**: the AppImage replaces its own file, as a Windows copy does (`electron/updates.ts` ›
  `canReplaceItself`: only a program running inside the mount its runtime names, so a copy started from
  another AppImage's terminal can't pass for one); a `.deb` copy belongs to the package manager, and
  electron-updater would install the next one through an administrator's password, so it's told of each
  new version instead, with a download button. An AppImage in a folder its user can't write to is told
  the same. electron-updater picks its .deb installer from a mark the `.deb`'s builder leaves in the
  resources both packages are made from; the AppImage is built first, so it carries none, and
  `check-package.ts` fails an AppImage that does. **Checked on GitHub's Ubuntu 24.04**
  (`app/scripts/check-appimage-update.ts`, 2026-11-12): 0.1.21, downloaded from the website, found 0.1.22,
  downloaded only what changed (187 KB of 137 MB), and on *Restart now* the new file took the old one's
  place under the new version's name and opened; closed instead, the new file took its place and didn't
  open. electron-updater opens the newer copy before the older has quit, so from 0.1.23 the older lets go
  of the single-instance lock first: still holding it, it could take the newer for a second launch, and the
  newer would quit, leaving none open. The newer copy inherits what the older had open, the older's mount
  among it, which stays until the newer quits (the older file is deleted, its space freed only then).
- **Where its files go**: the big files, settings and logs in `~/.local/share/Songbrew`
  (`electron/linux-data-folder.ts`), songs in `~/Music/Songbrew`.
- **Cards**: setup takes any NVIDIA card on Linux; one older than the RTX 30 series sings with ACE-Step's
  float16 fixes, tried on a T4 (`install.py` › `FIXES`), at up to two minutes a song. The site promises
  the RTX 30 series, as on Windows, and says older ones work, slower.
- **Checks** (both passed for 0.1.20, 2026-11-11): on a rented
  card (`engine/check_linux_app.py`, Modal's A10G, driver 610): the `.deb` installed by apt on a bare
  Ubuntu 24.04, setup (18 GB on disk) and a song in 46 s through the window; the AppImage opened,
  unpacked as it runs (a container can't mount it). On GitHub's Ubuntu 24.04
  (`.github/workflows/linux-packages.yml`, no card), where `kernel.apparmor_restrict_unprivileged_userns`
  is 1, as on a desktop Ubuntu 24.04: the `.deb`'s AppArmor profile installed and its copy run by a
  signed-in user with the sandbox on, what it carries checked and setup refused; the AppImage mounted
  through FUSE 3 and opened to setup.

## Downloads counted

The beta's measure needs how many people downloaded, and the app sends nothing. So the website counts its downloads (approved
2026-11-12, under $0.10 a month): CloudFront's access log goes to a private bucket of its own
with only each request's time, path, query, status, bytes, byte range,
browser's name and referring page (from 2026-11-25, to tell which post brought a visit: browsers cut a referrer from
another site to its origin by default, and the counter keeps only the `?from=` label or the site's name), never the
visitor's address or a cookie, and each file is deleted after 14 days (the privacy page's *Counting downloads*). The counter (kept private with the site's hosting, on Hub Nexus's shared download counter)
reads the log, keeps only the counts per day (each installer's downloads begun and complete, from browsers
and from installed copies updating themselves), and must run at least every
13 days while a count matters. The release's own live check names itself and is left
out; its downloads on the first day, 2026-11-12, came before it did, so that day's rows are its own. The stores'
copies aren't in it: Partner Center's acquisitions and App Store
Connect's installs have those, which only the maintainer can read.

## Later

- Translations of the app's words after launch (`app/src/words.ts` holds every word; the singing already
  works in many languages).

## Backlog

| What | Costs | Goes when |
|---|---|---|
| The open-source licenses builder is a copy of Hub Nexus's shared builder (and its helpers) at `c32e2b8` in `app/scripts/licenses/`, as this repo goes public and GitHub's runners build it alone (decided 2026-11-20) | A change to the shared builder reaches music only when copied again; a change here would fork it | Copy again when the shared files change (`app/scripts/licenses/README.md`). After 12-14 music switches to the public `hubnx/web-parts` repo, pinned by commit, which the generic part is lifted into (the builder, the notices collector, the Vite plugin, `app-notices.ts`'s merge); music keeps its own decisions, the Python notices, LAME and the models (agreed 2026-11-20), and this copy is deleted |
| Windows warns about a new app (SmartScreen: "Windows protected your PC") until enough people have run it | Some people stop at the warning; the Store's copy, first on the site's Windows card once its listing is live, skips it | A Windows code-signing certificate: Microsoft's Trusted Signing, about $10 a month, or a yearly certificate from a certificate authority (prices unverified; approved first, as it costs money) |
| On Linux, nothing checks the window's icon in a desktop's dock or the menu entry: the check machines have no desktop, only a virtual screen | A generic icon where Songbrew's should be, on some desktops | A beta user's screenshot; then the window's own icon (`BrowserWindow` › `icon`) if one shows generic |
| The website serves the downloads (CloudFront's free 1 TB a month) | About $11 per 1,000 downloads past about 7,500 a month | When the site's complete downloads near 5,000 in a month (the site's own count), its buttons point to GitHub Releases. **Not at the public repo** (decided 2026-11-20): only the site's own log leaves scanners out and measures visitors → downloads; GitHub's per-file counts include every bot. The README's buttons go to GitHub Releases from launch, so from 12-08 the counter also records each release file's GitHub count, as a second, unfiltered column (to build) |
