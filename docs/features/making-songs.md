# Making a song

Models: `../architecture.md` › *Models*.

## What the person needs

A full song with vocals from one press: an idea, or nothing for a surprise. Everything else optional
and plain. Progress that's honest and moves, and a song soon enough to keep trying.

## How rivals do it

Suno, Udio, ElevenMusic and Mureka each want an account and 4–7 actions before a song; Soundraw takes
3 clicks; Gemini about 3 once signed in. Most offer a
simple and a custom mode; Suno, Udio and Flow make two takes a press, and charge for both ("One is
always wrong"). People come with a moment, not a genre: Gemini's template gallery (an anniversary, a
birthday), Donna's "song for my dog", and the happiest reviews everywhere are songs for a sister, a dad,
a graduation. A hum or a photo as the start is now common (ElevenMusic's headline, Gemini, Flow, Donna).
Suno and Jukebox offer a singer choice; Mureka's doesn't work ("I click the button for a male vocal and
it gives me a female").

## Decided

| Decision | When | Why |
|---|---|---|
| **On a card under 12 GB the recognizer leaves the card after each hearing** and loads again for the next, a few seconds; bigger cards and Macs keep it (`engine/music_engine/hearing.py` › `Hearer.keep_loaded`). Before, an 8 GB card made one song and ran out of memory on the second: the recognizer (about 3 GB) stayed beside the sound model, 7.9 GB in use against 7.5 allowed. Found by `engine/check_memory.py` (`check_on_modal.py --memory-growth-check`, an L4 acting as 8 GB, 2026-11-17); ten songs in a row at 8 GB are now a release gate | 0.1.36 | 8 GB cards are the floor the site names and among the commonest; the beta's first Windows testers would have met it on song two. A Mac with 16 GB keeps it loaded, unverified: no Apple chip here, the first Mac reports are the test |
| **The best take first**, released in 0.1.35 (`app/src/best-take.ts`, `best-take-view.ts`): once the person's whole take is heard, another of the same words in the background: one on a Mac, two where a take takes under 30 s, one on a laptop's battery and none under 30%; a take with little singing made again whatever the power, at most twice and only until a retry sings ("The first try's singing was hard to make out; trying again…"), then said plainly ("We couldn't make out much singing in these takes…"); *Make another take* never hands over a take with little singing. Little singing is the engine's word, not the lines' (a hearing that heard under half the lines marks none, so a rule over the lines could never fire: found by the stand-in's check): the recognizer's words, whatever they matched, under 10% of the lyrics' sung words (`engine/music_engine/hearing.py` › `LITTLE_SINGING_SHARE`, sent as `little_singing`). **Measured** (`engine/check_singing_heard.py`, an L4, 2026-11-14): 99 kept takes known good, heard again as the engine hears them (the example songs, Spanish among them, the store songs, the demo's, the full engine check's in English, Spanish and Japanese, the redone lines') and 3 instrumentals heard against lyrics: **0 of 99 false fires** (the lowest good take recognized 17.6% of its words) and 3 of 3 caught (2–3%); "over half the lines unheard" fired on 7 of 99 (7.1%, 4 of the 10 example songs), over the 5% bar, so it only words the offer. The name-line and line-fix takes kept no audio, so they weren't heard again. Once one is heard, the panel says so when it sang **two lines more, or a chorus opening more** ("Take 2 sings 2 more lines of the lyrics."; "Take 2 sings the first line of 1 more chorus.", where an occasion's name sits, counted first; over a take with little singing, "Take 2 has clearer singing.", adding no lines to the counts, as that take's were never counted), and a press plays it; a one-line gain over the person's take is within the recognizer's own misses, so it's counted once per extra take, not offered. The offer, and each take ready, are read to screen readers from a polite live region. Every take stays in the list, nothing reorders. *Make another take* claims the take on its way or made, so nothing is thrown away; any other press calls it off, and the engine stops it at ACE-Step's next mark (before its music or its decoding), so the press waits a stretch, not a take. Counted for the retro, and sent in *Send just my numbers*. Checked by `app/scripts/check-best-take.ts`. **The wait, measured** (`engine/check_cancel.py`, an L4, 2026-11-14): a whole take 10.5 s; a press during the background take's music started the person's music 1.1–2.5 s later, and 0.5–0.9 s in its decoding (once it had just finished, and was kept as a take). On a Mac, whose take is about five times as long, the worst should be about 12 s (est., no Apple chip here) | 2026-11-14 | Whole takes vary: 31 and 24 of 32 lines in the store songs' two takes of one song (2026-11-12), 5 to 10 lines with words skipped across the demo video's three; the best of a few is a much better song, counted by what a person hears (the recognizer) rather than ACE-Step's own lyric score, and the person's computer only pays time it would otherwise idle while they listen |
| A song left to decide its own length is still made long enough for its words, but says nothing about it; the note "Made 3:15 long so every line fits; you chose about 3:05" shows only under a length the person chose | 0.1.18 | It stood under a song left to decide, naming a length the text model had suggested as the person's choice |
| One press makes a song; an empty idea makes a surprise, picked from a list by the song's seed | 0.1.0 | The design rule *a first song in one click* |
| Style examples under the idea box (Upbeat pop, Acoustic ballad, Hip-hop…); a picked style also brings tempo and key through the text model | 0.1.0 | Soundraw starts from genre tags; people rarely know what to type |
| **Style chips that vary**: each chip holds five fuller ideas (a subject, the instruments, the feel, often the voice) and fills the next one each press, starting from a random one each time the app opens (`app/src/words.ts` › `examples`) | 0.1.24 | Seen 2026-11-10: songs in one style all started from the same line; a fuller idea gives the text model the instruments and the feel to write into the style. Measured after: they wrote repetitive lyrics twice as often as the short ideas (39% of writings against 19%), so 0.1.26 writes up to four times (`lyrics.md` › *Decided*) |
| *My lyrics* and *No singing* beside *Write for me* (shortened 2026-12-09 to fit one segmented control); a length (*Let the song decide*, or 1–4 minutes; the engine takes 30–240 s) that's honored | 0.1.0 | The basics every paid rival offers |
| No planner: ACE-Step's Simple Mode (its small text model) writes lyrics, style, tempo and key from the idea | 2026-11-01 | `../architecture.md` › *Models* › *The planner is off by default* |
| The language is locked to the idea's (or the computer's) | 2026-11-02 | Ten ideas on a rented card: locked, 10 of 10 right |
| The progress bar is paced by time against this computer's last song and glides; it never runs back | 0.1.8 | The laptop test: "the progress moving could be smoother" |
| One take a press stays; *Make another take* is a press away and keeps the song | 2026-11-10 | 75 s a take on a Mac; rivals' two takes cost their users double, "one is always wrong" |
| No control the model ignores: a singer choice (female, male, any) only if ACE-Step follows the tag. **Measured, and not built**: the same songs, seeds and words with "female vocal" or "male vocal" ending the style, the vocals pulled out (Demucs) and their pitch measured, sang clearly higher for the female tag in 2 of 6 pairs, the same voice in the rest | 2026-11-10; measured 2026-11-12 on a rented A10G (`engine/check_making.py`) | Mureka's and MusicGPT's users complain of the wrong singer; a switch that fails is worse than none |
| **Occasion starters with the person's line**: *Birthday*, *Wedding*, *Anniversary*, *Graduation*, *Thank you* and *Friendship* beside the style chips, each filling the next of its ideas and asking for a name; the name goes into the occasion's line ("Happy birthday, dear Maya"), which the box shows as it's typed and the engine sings first in every chorus (after the first sung line where there's none). The name isn't put to the text model | 0.1.24 | Gemini's template gallery and Donna show people come with a moment, not a genre. Asked on a rented card, the 0.6B text model kept a name given in the idea in 0 of 40 writings, and in 3 of 40 told to sing it, dropping it ("Happy birthday to you, dear") or cutting it short ("Oluwa"): writing again can't fix that, so the engine sings our line, as typed. The occasion picked shows pressed, as the take playing does (0.1.30), since it decides whose line the name goes in |
| **An exact length for *No singing***: with no words, the lengths are exact (30 and 45 seconds, 1 minute, 90 seconds, 2–4 minutes), and a length already picked moves to the nearest | 0.1.24 | Video makers want "45 seconds that end". Measured on a rented card: 9 instrumentals asked at 30, 45 and 60 s came out exactly that long, their last second 35–46 dB below their middle: they end, they don't stop mid-phrase |
| **A length is *about*: the words come first.** A length too short for the lyrics is raised to fit them, and the song says so | 0.1.13 (`lyrics.md` › *Decided*) | A 2:00 song with 39 lines dropped 10 of them without a word (a power user's measurements, 2026-11-10) |

## Speed

Measured on the maintainer's M3 Pro (2026-11-04): a 2:51 song took 73 s; writing 10.5 s, a pause before
the music 10.6 s, the music 11.7 s, decoding 13.3 s, saving 2.8 s, then about 20 s of lyric timing.
0.1.8 brings the song back before its lyric timing (about 20 s sooner) and lets another take skip the
text model (13.6 s sooner).

**Make song to a song that plays, on rented NVIDIA cards, as of 0.1.44** (2026-11-19, from the release gates' logs; an
L4 limited to each size, about an RTX 3080's speed):
- **8 GB**: a median of about 40 s, 35–51 s typically, one at 61 s (20 songs: the 0.1.44 gate and the run before it,
  each song's playable moment from its engine log's timestamps). The lyric timing and the hearing then take
  20–30 s more, without holding the song back. One runaway writing took 236 s (the writing guard, `text-model.md`).
- **12 GB**: 29–45 s to the song heard (11-17, `l4-memory-12gb-extras/`); playable sooner, not separable in that run's log.
- **16 GB**: 22–35 s to the song heard for full-length songs (11-18, `l4-memory-16gb-extras/`); playable sooner.
- **24 GB**: 19–29 s through the app, warm (19 s on Windows, 11-03, and 29 s in the Linux check, 0.1.21, both on an A10G); the session's first
  song 55 s, as it warms the models up, and another take 6 s (the demo film, 0.1.30).

The site says "under a minute on most cards (about 40 seconds on a fast 8 GB card)" (`site/src/downloads.ts`), as the store listings do: the minimum, an RTX 30-series card with 8 GB, includes cards slower than the L4 (3050, 3060). The 15–30 s it said
before was the 24 GB card's, warm, and was never true at 8 GB.

Earlier: 5–20 s a song in the engine at 24 GB and 15–21 s set as 8–12 GB cards (the speed check), before
the 8 GB fix (0.1.36), the lyric checks' rewrites and the best take first's background take. On a rented Windows machine
(A10G, 2026-11-03) the engine made the 12 check songs in 4.8–20.6 s each, every language right, and
the installed app a 2:17 song in 19 s. The
pause before the music is unexplained (inside ACE-Step's own code on a Mac).

**Hardware floor**: NVIDIA cards older than the RTX 30 series need ACE-Step's open float16 fixes
(`first-run.md` › *Backlog*). With ACE-Step's settings and no planner, a song takes 27.0 s on an M3 Pro
with the sound model and decoder in float16 (47.3 s in float32 the same run), 30 s on a T4, and
15–21 s on an L4 or A10G (about an RTX 3080) set as 8–12 GB, 7–9 s at 24 GB; with the planner 75 s,
124 s, 30–41 s on the L4 (17–19 s at 12 GB with the models kept) and 12.5–29.3 s on the A10G. **16 GB
Macs**: the speed test peaked at 13.4 GB, partly in float32; float16's peak isn't measured yet. **Only if the
planner comes back on**: FlashAttention 2 (without it ACE-Step plans without CUDA graphs, 37 s instead of 5.6 s on
an A10G) and cheaper moves on 8 GB cards, where the planner never leaves the card.

## Next

- Find the Mac's pause before the music (ACE-Step's preparation on Metal), then its decoding.

## Later

- A *Best quality* switch: XL turbo and the 1.7B or 4B text model on Macs with 24 GB or more and big
  cards (about 2 min a song instead of 75 s, est.), after a blind test; the planner's blind test run
  again, judged on whether every line is sung.
- A hum as the start (ACE-Step's cover on a phone recording, on the computer); a photo as the idea
  (only with a small local picture model); a short bundled preview per style chip.
- **Songs longer than 4 minutes** (Suno makes up to 8, ACE-Step up to 10), if users ask, after a card test of quality
  past 4 and of a 16 GB Mac's memory (agreed 2026-11-12).
- **A local API, and through it an MCP server**, so other tools, an AI assistant among them, make songs through the
  open app on the person's computer; then **many names at once**: one occasion song made for each name of a list,
  queued (a class, a team).
- **Test first**, each one measured in a release's card run (ideas of 2026-11-12 that no rival has
  yet): **the name said right**, a "sounds like" spelling sent to the singer while the lyrics show the real name
  (does ACE-Step sing the spelling as written?); **a few things about them**, two or three facts woven into an
  occasion song (the text model kept a given name in 3 of 80 writings, so how often do facts survive?); **two
  languages in one song** (can the text model write it?).

## Backlog

| What | Costs | Goes when |
|---|---|---|
| The best take first: a background take's hearing (the engine's later job) can't be stopped, so a press while it runs waits for it: a few seconds on a card, est. up to about 10 s on a Mac; its lyric timing is already skipped (`time_lines` false) | A short wait now and then, right after a background take finishes | Hear in the background only while the person is listening (the player playing), or an interruptible recognizer. **Tried 2026-12-20 and not taken**: gating on the player took 787 lines, a new channel from the window, and its review found five races in the engine's queue (a hearing lost, reported twice, or started during a cancellation), all for a wait of a few seconds. Waits for an interruptible recognizer, which needs no change to the queue |
| **The occasion's name line is often skipped by the singer**: measured on a card (`engine/check_name_line.py`, an A10G, 2026-11-12): 6 occasions × 3 seeds, every take heard, the line sung at **31 of 47 chorus starts (66%)** as the app adds it before each chorus's first line, and 27 of 42 (64%) in that line's place, so **its place stays**; the name at every chorus start in 4 of 16 takes, while the best of each occasion's three takes reaches 67–100% (about 85% on average). The demo video's 2 of 6 was a small sample | One take in four keeps the name in every chorus, the promise the softer words (0.1.31) no longer make | **The best take first** (released in 0.1.35) counts the name's choruses first and offers the take that sang more of them; the rest: *Fix this line* |
| Cancel waits for the current stage (writing, then music) | Up to the music's 7–27 s | Stopping the engine mid-song and reloading, if people ask |
