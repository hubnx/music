# Takes and editing

## What the person needs

Another go at a song without losing the first; fixing one part that came out wrong without remaking
the rest; comparing takes at the same moment and keeping the best.

## How rivals do it

Suno and Udio make two takes a press; every paid vocal app and most local ones can replace a section,
but users can't find it (ACE-Step Studio #65) or fear it overwrites the old take (#66). Ohm Studio's *Take Lab* plays
2–4 takes from the same moment at matched loudness; SongForge groups variations and reworks a song at
three strengths, the original kept; AnalogAlchemy remixes, repaints and morphs.
Suno's editor shows a song as named, colored parts to
replace, add or move, and takes edits in plain words ("a gospel choir"), its most praised v6 feature,
though "Replace Section changes too much"; Udio's Sessions redo any dragged stretch with A/B and undo;
ElevenMusic names its restyle strengths in words (Spot on, Close, Balanced, Loose); Song Peak redoes a
marked passage; ACE-Step itself has *Retake* (small changes, same tune) and *Edit* (new words, same
tune).

## Decided

| Decision | When | Why |
|---|---|---|
| **Takes under one song**: *Make another take* and *Redo* add numbered takes to the song (linked by a song key, never a file name); one can be kept (★); switching takes plays on from the same moment | 0.1.4 | Nothing is lost; Ohm Studio's Take Lab |
| Another take keeps its song's words, style, tempo and key, and skips the text model | 0.1.8 | The laptop test: written again, 80 BPM in C minor became 70 in D minor |
| **Redo a part**: *Redo* beside each verse or chorus whose lines were timed makes that stretch again (ACE-Step's repaint, told the exact stretch, half a second before its lines and a second after) as a new take, and plays it from just before the part | 0.1.5 | On three real songs (`engine/check_on_modal.py --redo`): the rest unchanged, each part in 8–12 s, its lines timed again (5 of 5, 15 of 15, 3 of 4), Whisper heard 74%, 96% and 65% of its words. Still a take to judge, as rivals' "replace a section" is |
| *Edit lyrics and remake* puts the song's idea and lyrics back in the form | 0.1.0 | Fixes a weak first take's words |
| The song's shape as a strip of parts above the lyrics (Intro, Verse, Chorus), each pressable; its *Redo* stays beside the part's label in the lyrics | 0.1.11 | Suno's editor shows a song's shape at a glance; our timing already knows where the parts start; one control does one job |
| The strip and the *Redo* buttons name a part without the performance note the text model adds ("Verse 1" for "Verse 1: Male Rap"), numbered by that name; each block is at least as wide as its name, and a long strip wraps; the lyrics keep the whole label | 0.1.18 | The store screenshots: six parts with notes showed as "Verse …", "Ch…", "C…" |
| The strip shows every part with lines to sing: one whose lines weren't timed stays in its place, dashed and not pressable, so the numbering never skips; an instrumental break or a stage direction ("Final synth chord fades out") isn't a part there | 0.1.18 | A review of the store screenshots: "Chorus 1, Bridge, Chorus 3" reads as a bug |
| Picking another song opens it at its top; another take of the same song keeps the place, to compare them there | 0.1.18 | The column kept the last song's scroll, so a new song opened mid-lyrics, its title and takes out of view |
| **Two ways to redo a part, neither re-leveled**: *Redo* holds the rest at every step, so the new stretch follows the song's beat (ACE-Step's conservative repaint); *Redo with new music* holds it for the first step only (balanced, strength 0.9), the rest still spliced back; ACE-Step's re-leveling of the whole take is off on redos; a stretch may be as short as a quarter second | 0.1.12 | A power user measured the drums kept at 0.96 and 0.72 of the original's in the conservative mode against 0.25 and 0.07 by the default, the audible "patch"; the re-leveling turned kept parts down (ACE-Step #1374); ACE-Step's own floor is 40 ms. The aggressive mode remakes the whole song with no splice, so it isn't a redo of one part |
| **Fix this line, from the take's own singing**: beneath a line marked *Not sung* that the take sings elsewhere, as a chorus does, and that the engine's timing timed, one press lays a sung copy over the gap, fine-tuned, heard and judged by the frozen measures; one answer a line, kept with the take ("Line fixed: play it", or "Couldn't fix this line naturally"). The generated tries (a redo of the line's stretch) are out of the app, on the backlog | 0.1.41 | Measured on a card: a copy fixed 4 of the 8 lines that had one; a press takes about 25 s on a card acting as 8 GB, 10 s when it can't fix. Offered on 53 of 82 such lines on a 24 GB card and almost none at 8 GB, where the engine's timing fails; a skipped line it didn't time has no gap to fill, and a press there crashed until the release gate caught it |
| A redone take says what it came from, in *How it was made*: "“Chorus 2” of take 1 made again, keeping its beat" (the source take by its number; "a take since moved to the Trash" if it's gone). Takes compare by switching between them at the same moment, as before | 0.1.15 | The power user's suggestion 5: a redo that doesn't say which take it came from can't be compared |
| **A redo's loudness matched at its edges**: the redone stretch's level just inside each edge set to the take's there, the correction sliding across the stretch so the redo keeps its own rise and fall, eased in over a quarter second, at most 12 dB; an edge at the song's start or end, or silent on either side, is left alone | 0.1.17 | Measured on 55 redos from the card runs: the sound's color holds across a splice, but a redone part's edges landed a median 3 dB off, up to 18 dB, the patch a listener hears; matched, steps over 3 dB fell from 34 of 110 edges to 2. The power user's suggestion 3 ("the redone part's volume matched to its neighbours") |
| **Restyle at three strengths, the original kept**: *Restyle* beside *Make another take* opens a form: the new style, typed or from eight style chips, and how far, *Close* ("the same song, with a touch of the new style"), *Balanced* (the default) or *Free*; the song is made again as a new take (ACE-Step's cover), its words, tempo, key and length kept, and *How it was made* says which take, in which style, how far | 0.1.25 | Measured on a rented card (`engine/check_restyle.py`): each step about doubles how far the sound and the style move (sound 0.020, 0.044, 0.111 of the 0.14–0.21 between unrelated songs; the tune kept 0.90, 0.82, 0.59), and the words hold at each. SongForge reworks at three strengths, the original kept; ElevenMusic names its strengths in words. ACE-Step's own advice (a cover strength of 0.2 for a style transfer) matters little: how near the source's own sound the first step starts decides it, and from 0.4 a take is the source, barely tinted |
| A redo's edges stay at its lines' times, not on bar lines | 2026-11-11 | *Keep the beat* holds the kept parts at every step, so the new stretch follows the song's beat through the splice anyway; and the tempo alone gives the bar's length, not where the bars fall, which would take a beat tracker |

## Next

1. **Extend** at either end: a repaint with a start below 0 or an end past the length, which ACE-Step
   pads with silence; only our own check blocks it today. **Its brief, gate 1 (2026-12-10)**:
   *+ Add before* and *+ Add after* at the ends of the song's strip, a new take of the
   whole song; a card measurement (`engine/check_extend.py`) decides before any app work; nine acceptance criteria and
   three parts, each sized for one fresh agent.

## Later

- "A little different": a *close / different* choice beside *Make another take* (ACE-Step's *Retake*).
- New words, same tune (ACE-Step's *Edit*), as *Edit lyrics and remake* keeping the music.
- Trim and fade a take without remaking it; takes level-matched when switched, with a note on a take
  ("better chorus") and ACE-Step's quality score to sort weak takes down (Ohm Studio, AnalogAlchemy).
- Redo a stretch dragged on the waveform, besides the parts (AnalogAlchemy, Udio), if people ask.
- **Bring your own songs**, test first: restyle or redo parts of a song made elsewhere that the person owns (an idea
  of 2026-11-12 that no rival has yet); never another service's songs it keeps
  the rights to, such as Suno's free plan's.
- Never: a multitrack studio or a score and MIDI.

## Backlog

| What | Costs | Goes when |
|---|---|---|
| Redoing a part of a take redone moments before, whose own lines haven't come yet, starts from its stand-in lines | The first redone part stays untimed | Merging against the source take's record when the lines come |
