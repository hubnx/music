# The audio editor

Decided 2026-12-15. hubnx Music grows from an app that makes songs into **a free, open-source editor for every kind of
audio**: podcasts, interviews, voice-overs, audiobooks, songs, field recordings. Making songs stays, as one of its tools.

## What the person needs

Open a recording of any length, hear it, cut what's wrong, make a voice clear, take a song apart, bring it to the right
loudness and save it, quickly and without learning a studio first; and, when they want more, the depth of a
professional editor. All of it free, on their own computer, on Mac, Windows or Linux, with nothing uploaded.

## How rivals do it

Six rivals were read control by control (Audacity, Adobe Audition, iZotope RX, Ocenaudio, GarageBand, and Descript's
audio side). In short:

- **Audacity** is free and open source and has everything in some menu, but its users call it dated and hard; its
  noise reduction needs hand-set sliders; its machine-learning tools are a separate Intel add-on; 4.0 dropped macros and
  batch, and only three effects preview live.
- **Audition** is the professional editor (waveform and multitrack), at $22.99 a month with no free tier.
- **iZotope RX** is the standard for repair (a spectrogram you select and heal, 40-odd repair modules, vocal and dialogue
  separation) at $399 to $1,399, with no Linux version.
- **Ocenaudio** is free and simple, and is praised for what others lack: every effect heard live while its knobs turn,
  several selections at once, near-instant edits on multi-hour files. It is closed source and edits one file at a time.
- **GarageBand** is a free multitrack recorder and arranger for music, on Apple's systems only; cleaning up speech in it
  is manual.
- **Descript** edits speech by editing its transcript, and its Studio Sound re-voices a recording; both need the
  internet and its credits, which its users say run out fast.

## Decided, and why

1. **One editor that opens on every computer, with no setup.** Editing, effects and export need no graphics card, so
   anyone can use it; only making songs keeps its hardware needs and its one-time setup. The app then opens to the
   editor; making a song is a tool in it (*New song*), and a song made opens in the editor.
2. **Each job one step, the depth behind it.** Clean up a voice, remove vocals, cut a podcast by its words, reach a
   loudness target: each a single action with its result heard before it's kept, and every setting one *More* away.
   This answers both Audacity's and Audition's most common complaint.
3. **Everything heard before it's applied, nothing destroyed.** Edits are kept as a list over the original file and
   made only on export, so every change undoes, multi-hour files stay fast, and every effect plays live while it's set.
4. **The machine-learning tools run on the computer, free, on a selection**: voice clean-up, splitting a song into its
   parts, a transcript to edit, later repair. No upload, no account, no credits; each model downloads the first time its
   tool is used, its size shown first.
5. **Parts shared with hubnx Video are built once.** Speech to text, voice clean-up and editing by transcript come from
   hubnx Video; splitting into parts, repair and the audio editing itself are built here; both apps use them from one
   shared package.
6. **Open formats, no lock-in**: the original files are never changed, a project is a plain file listing the edits, and
   export goes to WAV, MP3, FLAC, M4A and OGG.
7. **The name becomes *hubnx Audio* at the editor's first release**, beside hubnx Photo and hubnx Video: the name says
   what it is for every kind of audio. Until then it stays *hubnx Music*, since no page may promise an editor that isn't
   released. The address moves with it to audio.hubnx.com, since every hubnx app is named for its address word;
   music.hubnx.com then redirects there and keeps serving installed copies their updates. The repository and the data
   folder keep their names. The new address's zone is made (2026-12-15), delegated and serving nothing until release 1.

## The tree

Each release is a few days' work, shipped alone with its tests and checks.

1. **Open, cut, save.** Open any audio file, any length; waveform; select, several selections at once; cut, copy,
   paste, delete, silence, trim; fades, gain, normalize; bring it to a target (podcast, streaming, audiobook); undo
   everything; export WAV, MP3, FLAC, M4A, OGG. The app opens on every computer, Intel Macs included. *New song* is a
   tool; a song made opens in the editor. The name becomes hubnx Audio.
2. **Clean a voice, take a song apart.** Voice clean-up in one step, on a selection, before and after heard; a song
   split into vocals, drums, bass and the rest (remove the vocals, keep only them). Both local. The **History** list
   (below), and the first **track rows**: one for each of the song's parts (*A track's row*).
3. **Speech by its words, effects heard live.** A transcript to edit (delete words to cut them; filler words and long
   silences found); EQ, compressor, noise gate, de-esser, reverb, pitch and speed, each previewed live.
4. **Repair and repeat.** A spectrogram to select in by time and pitch, and heal; clicks, hum, clipping, plosives,
   breaths and echo; a chain of steps run on many files at once.
5. **Several tracks.** Tracks to arrange and mix, recording (a microphone or the computer's own sound), music that dips
   under speech by itself; a part of a song made again or extended in place, as making songs does today.
6. **Phones.** The editor on phones (cut, clean up, take apart, save), after the desktop's first releases; making songs
   stays on computers, since it needs a graphics card. Its own read of the phone editors comes first.

## Release 1, reviewed before it is built (2026-12-17)

What the plan above left open or got wrong, and what is decided:

| Gap | Decided |
|---|---|
| **A long recording doesn't fit in memory.** The window's own decoder holds a whole file as raw sound: 4.1 GB for three hours of stereo at 48 kHz | A separate program decodes the file in pieces to a working copy on disk, with a waveform overview, and the window plays and draws from those. Built first and proved on a three-hour file before anything rests on it: the waveform starts to show within 2 seconds, and the app stays under 1 GB of memory |
| **An audiobook's target isn't a loudness.** Podcast and streaming targets are measured in LUFS, ACX's in RMS with a limit on background noise, so one *Loudness* setting can't serve all three | Podcast: -16 LUFS, within 1, true peak at most -1 dB (Apple's audio requirements). Streaming: -14 LUFS, true peak at most -1 dB (Spotify's, read second-hand). Audiobook: RMS from -23 to -18 dB, peaks at most -3 dB, noise at most -60 dB RMS (ACX; the first two read through Audacity's guide). The second-hand numbers are read on their own pages before they are built in. Each target shows its numbers and whether the file passes, since raising a quiet recording raises its noise too |
| **"Opens on every computer" isn't true of today's packages**: the Mac download, the Homebrew cask and the Mac App Store copy are for Apple chips only | The website, GitHub and Homebrew get an Intel Mac build, and the update feed lists both. The Mac App Store copy stays for Apple chips, because it has to carry the song engine, which has no Intel build; the site says which one to take |
| **A computer that can't make songs meets a failed setup.** One of the two people who have written to us so far had one | The first screen has two starts, *Open a file* and *New song*. On a computer that can't make songs, *New song* says in one line what it needs, and everything else works |
| **Which FFmpeg**: hubnx Video's build is GPL, with a video encoder sound doesn't need and a license that doesn't fit the Mac App Store | An LGPL build for sound only, from the same script without x264, run as a separate program with its source offered. It also saves MP3s, replacing today's separate encoder, once songs saved both ways compare equal |
| **A song opened in the editor**: its lit lyrics, *Fix this line* and *Redo a part* follow the take's own timing, which a cut moves | Editing opens a copy as its own project. The take stays as it was, with its tools; they aren't offered on the edited copy |
| **Lost work** wasn't mentioned | The list of edits is saved after every change, so a crash loses nothing. If the original file has moved, the project asks where it went |
| **Working without a mouse** wasn't mentioned | A selection can be typed as two times, moved with the arrow keys and read out by a screen reader |
| **What undo says, and how history looks**, wasn't decided. hubnx Photo offered one for the three editors, from its design system | **Taken (2026-12-17).** Each change is a named step with its value, and here its place too, since the same change is made many times along a recording: "Gain +3 dB · 1:12 to 1:40", "Delete 4.2 s at 2:05", "Fade out · 3 places". Release 1 keeps every step that way in the saved list of edits, and *Undo* and *Redo* name the step. The **History** list comes in release 2, as Photo's does: press a step to go back, later steps turn muted and stay until the next change. Going back also brings back that step's selection, as RX's *Restore Selection* does. Why: Audition, RX and Audacity all have such a list |
| **Too much for one release** | In this order: long files, the waveform and undo; cutting and trimming; WAV and MP3; fades, gain and the targets; the first screen and the Intel build; FLAC, M4A and OGG; several selections at once. What isn't done waits for the next release, from the end of that list. The new name and address come last and can follow on their own, so a store's question about the name never holds up the editor |
| **How we'll know it worked** | Four weeks after release, the share of the website's visitors who download has doubled, and people's reports or reviews name an editing job. If not, the first screen and the site's words are rethought before release 3 |

## A track's row (2026-12-17)

Photo's layer row, taken so the three editors match, first used for a song's
parts in release 2, then for every track in release 5.

| Part | As Photo's, or what differs and why |
|---|---|
| Height, name, muted second line, *Selected* fill, a lock always in view that unlocks when pressed | The same. The second line says the kind and the level: "Vocals · -3 dB" |
| On or off | A speaker (*Mute*) in the eye's place: the same spot, the icon for sound |
| ***Solo*** | Added beside it: hear only this track. Audition and Audacity both have it, and a picture has no such need |
| Level | On the row, not above the list: tracks are set against each other while they play. 48 high is the folded row; an open track is taller, for its waveform, and shows the level's slider on a second line |
| Thumbnail, mask | None: the waveform sits beside the row |
| Order | Changes nothing you hear, so "top is the front" isn't said |
| Words | *Tracks*, not *Layers*; *Undo*, *Redo*, *History*, *Reset* and *Auto* as in Photo |

## To settle while building release 1

- The engine for editing lives in the app itself, not in the Python engine that making songs needs: the working copy's
  format, how much disk it may take, and when it's removed.
- Models: an ONNX build of a separation model (Demucs, MIT) for release 2, run without Python; checked for license and
  speed on a computer with no graphics card.
- The move to audio.hubnx.com: its zone is made (2026-12-15); left are its certificate and CloudFront's alias, every
  music.hubnx.com page redirected to its new address (search engines told), the update files installed copies read
  still answering at the old address, and the stores' links, the guide and every page that names the app changed in
  the same release.

### Settled 2026-12-20, before the build

Release 1 is built in 41 small parts, in the order of *Too much for one release*. These choices were open; each is the
one taken, with its cost.

| Choice | Taken | What it costs, and why not the other way |
|---|---|---|
| Where editing runs | In the app: TypeScript in the window and the main process, with FFmpeg as a separate program | Messages between them must stay bounded. The Python engine would need song setup first and has no Intel Mac build |
| FFmpeg | An LGPL build for sound only, from a recipe in `app/scripts/`, each build's output checked against a recorded digest, its source kept and offered | A build per system. A maintained fork would drift |
| The working copy | 48 kHz stereo, 32-bit float, on disk, with a peak overview beside it | 4.15 GB for three hours. A file's own rate and channels would keep more, but make playing, measuring and mixing harder |
| Disk | One working copy at a time; 2 GB of free space always left; removed on close, failure or replacement, and leftovers swept at the next launch | Reopening decodes again. A kept cache would pile up private recordings |
| The bar for long files | From choosing the file to the first waveform drawn, at most 2 seconds, and the whole app, FFmpeg included, under 1 GB, on a cold three-hour file | Measured before anything is built on it |
| Playing and saving | One shared list of spans that playing, previews and saving all read; playback through a bounded queue | Seeking and running dry need care. Writing a new file per edit would rewrite hours of sound |
| A project | Plain JSON the app keeps, saved before a change counts as made, naming the original by its exact fingerprint | Relinking takes a moment. A file beside the recording would need wider access and show its path |
| Selections | Whole sample frames, start included and end not; the arrow keys move 10 ms, a finer step one frame; overlapping selections merge | Times shown must round with care. Seconds would drift. The clipboard stays inside one project |
| Fades and levels | Straight-line fades; *Normalize* to -1 dBFS with one gain across the channels and the selections | Curved fades and per-channel gain add settings or change a stereo picture |
| Saving | Always a new file, never over one: WAV 16-bit (RF64 past 4 GB), FLAC 24-bit, M4A AAC at 192 kb/s, OGG Opus at 128 kb/s | A name to choose each time, which protects what's there |
| MP3 through FFmpeg | Only once real songs saved both ways compare equal by ear and by measure: aligned within one frame, level within 0.2 dB, correlation at least 0.99, nothing clipped or dropped | Bytes never match between encoders, so they aren't compared |
| Targets | The table in *Release 1, reviewed* stays provisional until Spotify's and ACX's own pages are read. ACX's noise is measured on room tone the person selects | A guessed noise floor can pass a file that fails |
| The first screen | Song tools load only when *New song* is pressed; a computer that can't make songs is told at once, and an unclear graphics card still offers setup | *New song* starts a moment slower |
| A song in the editor | Its own FLAC copy, made when the person edits it, so it survives a take renamed or deleted | Disk. Opening every take on its own would get in the way of comparing them |
| Intel Macs | Two signed disk images, one Mac download card that picks the right one, one Homebrew cask for both, one update file listing both | A universal build would be twice the size. The updater's choice is proved on both kinds of Mac before release |
