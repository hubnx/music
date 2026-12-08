# Voice and style

Models: `../architecture.md` › *Models*.

## What the person needs

Songs in a style that's theirs: a genre pack, a musician's own style from songs they own, later their
own voice. On their own computer, never uploaded.

## How rivals do it

Suno (paid, 18+), Mureka (its top plan), ElevenMusic (one slot free), Donna and Jukebox offer your own
voice, Udio and Mureka preset singers; ACE-Step Studio ships 131 style add-ons and training, Remiqora and
Song Creator Pro train them too; AnalogAlchemy and Song Peak train your own voice. Users: "not sound the
same as your own voice no matter how you record it" (Suno); "The Lora effect is not noticeable"
(ACE-Step #728); vocals "completely unintelligible" with add-ons (ACE-Step Studio #24). Suno's *My Taste*
records listening by default.

## Decided

| Decision | When | Why |
|---|---|---|
| "Our own model" means styles, not a new model: style packs (LoRAs) and musicians' styles run on top of ACE-Step, on their own computer | 2026-10-31 | `../architecture.md` › *Models* |
| **Your own voice is built, as studio phase 3's second way**: beside singing a part yourself, the AI sings a whole song in your voice from a short recording at the computer. Free, and the voice never leaves the computer. Not before the launch; its checks start in January beside phase 2's license search, and it needs phase 2's separation (the AI's voice taken out first). Its steps, each a gate: (1) a voice-conversion model whose code **and** weights both have a license we can ship: Seed-VC first (zero-shot from seconds of voice, no training; GPL-3.0, which the app's AGPL-3.0 can carry, read from mirrors only, so its own card and LICENSE are read first), then RVC (a model trained per voice from about 10 minutes; its upstream license is a usage agreement, not plainly MIT), then an ACE-Step LoRA (about 8 songs of the person singing, an hour on a 3090: too much to ask of most); (2) a likeness test on Modal's free credit (about $1–2, inside the $5 reserve rule) on consenting voices from a dataset whose license allows it, the bar frozen before it runs: sounds like the person (a speaker-likeness score), every word still heard by our hearing, no seams; (3) only your own voice: recorded live at the microphone reading a phrase shown on screen, no file upload, as Suno checks; the microphone through both stores' reviews, as phase 3 already needs | 2026-12-02 | A rival's ad for it ("Made an AI song? Put your own voice on it. $12/mo instead of $30, billed yearly. Ends Dec 4."): Suno and Mureka sell it in plans of $30 a month and take a license to the voice; the local rivals that have it (AnalogAlchemy, Song Peak) charge. Users want it ("I do like the new feature were I can put my own voice on it", Donna) and say the paid ones miss ("not sound the same as your own voice", Suno), hence the likeness gate. Cloning someone else's voice is a legal risk (voice and likeness laws such as Tennessee's ELVIS Act), hence step 3. The sale itself isn't for us: the app is free |

## Later

- A style from a clip; style packs, shipped only after a blind test (the add-ons rivals ship are
  faint or garble vocals); your own voice (decided above); the same singer across songs, reused from your own takes, if ACE-Step can.
- Never a taste profile that records listening; at most one learned from starred takes, on the computer.
