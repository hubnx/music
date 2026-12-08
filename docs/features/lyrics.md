# Lyrics

## What the person needs

Good lyrics written for them, or their own sung exactly as typed; to see the line being sung as it's
sung, and to jump to any line.

## How rivals do it

Suno, Mureka, Gemini, ElevenMusic and Flow write lyrics for you; locally ACE-Step's *Simple* mode,
Remiqora (a local Qwen) and Song Peak do; Suno's *Simple* shows them only after the music. Suno has the
strongest lyric tools (rhymes, alternative lines, edits asked for in words), but its Variety setting
rewrites people's words by default: the most repeated lyric complaint across the cloud apps (Donna:
"IT CHANGED ALL THE LYRICS"; Udio "takes custom lyrics as mere suggestions"). Fixing one word without
remaking the song is Suno v6's most praised feature, and the wish behind three phone apps' complaints
("accept it or ditch the whole song"). Lyrics in time with the singing: ACE-Step Studio (word by word,
after a recognizer download, off by default), YuE2 Studio (drifts, #189), AnalogAlchemy, Song Peak; no
cloud app shows them by default (other companies sell synced lyrics for Suno songs). ACE-Step itself
sometimes skips lines (#391).

## Decided

| Decision | When | Why |
|---|---|---|
| **Writing**: the 0.6B text model at temperature 0.7, language locked; written again when lyrics loop, come back empty or in another script (up to four writings, below) | 2026-11-02 | Ten ideas, both text models, two temperatures, on a rented card: locked, 10 of 10 in the right language; the 1.7B no better, and slower |
| **Another script judged line by line**: lyrics with even one sung line mostly in another writing system are written again (Japanese lines of Chinese characters alone stay Japanese, an English hook in a Chinese song stays) | 0.1.30 | The demo video's English birthday song (2026-11-12) carried two Chinese lines among 52, far under the 30% of all letters the whole-song check needed; the singer would change language mid-song (`engine/music_engine/song_text.py` › `lyrics_problem`) |
| The person's own lyrics are sung as typed (the text model only adds style, tempo and key) | 0.1.0 | Their words are theirs |
| **Up to four writings, the least bad sung**: lyrics the checks refuse are written again up to four times (two before); when every writing is refused, the least bad is sung, not the last: one only holding a blocked term (the filter takes those lines out), then the most varied of those repeating themselves, then one in another language (`song_text.refusal_rank`) | 0.1.26 | Measured on a rented A10G (`engine/check_writing.py`): the fuller ideas the chips fill in since 0.1.24 wrote repetitive lyrics in 39% of writings against 19% for the short ones before, and the occasions' in 44%; a good writing came within two tries for 82% of the style ideas and 72% of the occasions', within four for 92% and 94%. A writing takes about 10 s on an M3 Pro, so a refusal costs that, never a song |
| **Filter** on lyrics the AI writes: slurs, strong profanity and explicit terms make it write once more; any left are taken out with their lines before singing (a section emptied with its name). Mild words stay (damn, hell, ass, sexy); own lyrics untouched. Word lists from LDNOOBW (CC BY 4.0) for English, which applies to every song, and Spanish, French, German, Italian, Portuguese, Chinese, Japanese and Korean, each kept to entries that are only ever vulgar (`engine/music_engine/blocked_words/README.md`); English also catches endings and compounds of the strongest roots | 2026-11-05, built 0.1.16 | Microsoft 11.16 and the stores' age ratings. The source's lists, used whole, would have cut innocent lines: Chinese 性 (as in 女性, woman), Korean 미친 ("like crazy"), English "girl on" ("girl on fire"); German "dick" means thick. Suno's filter "flags almost everything", so ours never touches a person's own words and never refuses a song |
| **In time with the singing**: the engine times each sung line from ACE-Step's attention, keeps only believable times and pulls in a first line that swallowed the intro; lines light up and play from a press | 0.1.4 | Against Whisper on 12 songs, most starts within half a second (median 0.3–1.3 s a song) |
| The song comes back first; its lyric timing (another pass of the sound model, about 20 s on an M3 Pro) follows once no other song waits | 0.1.8 | The laptop test: 20 s of a song's 73 spent before the person heard it |
| **Sung as written**: nothing we can send stops the sound model skipping or repeating parts; send the lyrics as written, at the suggested length | 2026-11-04 | Measured by `engine/check_lyrics_sung.py`: fewer copies made it worse (a part lost in 14 of 27 takes without its duplicate, 0 of 21 with it) |
| A person's own lyrics are never rewritten, and the form says so ("sung as you wrote them") | 0.1.11 | Rewritten words are the cloud apps' most repeated lyric complaint |
| **Every take checked**: once a take's lines are timed, the engine hears it with Whisper large-v3-turbo (mlx-whisper on Macs, downloaded with the models) in an idle moment, and the lyrics mark each line it never sang ("Not sung") and each sung twice ("×2"); a take that can't be heard stays unmarked | 0.1.14 | Takes kept missing verses with nothing to say so; the smaller sizes raise false alarms on 5–9% of sung lines |
| **Line times from the recognizer when ACE-Step's fail**: a take whose ACE-Step line times are judged implausible takes each line's time from the recognizer's hearing (its first word's start to its last word's end), so its lyrics light up and its parts can be redone; **from 0.1.31 a take ACE-Step timed only in part has its untimed lines filled the same way**, as a part with no timed line showed dashed and couldn't be pressed (the store pictures, 2026-11-12). The times stay in the lines' order, as a part's stretch spans its lines: each run of untimed lines takes the most lines that can be timed in order from the passes heard between the timed lines around it (a second's overlap allowed), so a line heard only in a later repeat stays untimed rather than holding back the lines after it, which a fresh review caught (`electron/line-times.ts` › `linesTimedByHearing`). Every song's timing verdict is logged (lines believed, too short, too long, out of order) | 0.1.19; 0.1.31 | Card runs on 2026-11-12 left 4 of 8, 8 of 10, 4 of 11 and 4 of 11 sung songs untimed (13–40% on 11-04), mostly lines squeezed under 0.8 s, and nothing said so; the judging hadn't changed. The recognizer, whose word times the research measured ACE-Step's against, timed most lines of 6 of the 7 such songs it heard reliably (on a rented A10G; `engine/check_songs.py` now hears every song and says which timed it) |
| **A line of vocables alone is never marked *Not sung*** nor counted among the lines skipped ("Ee-ya ee-ya", "(Ooh, ooh)", "Mmm-hmm": `src/lyric-lines.ts` › `vocablesOnly`, which the store pictures' ad-lib titles use too); the recognizer's data stays as heard, and only what the window says changes | 0.1.31 | The recognizer rarely writes vocables down: the demo video's two films (0.1.30, an A10G, 2026-11-12) marked every line of them alone *Not sung*, 12 of 12 across three takes, against about a third of the lines with words (5–10 of 24). Whether such a line was sung matters little to the person, while a false *Not sung* asks for another take for nothing. The engine's own checks (`check_songs.py`, the demo video's counts) still count them, so a research count includes them |
| **Chinese, Japanese and Korean lines compared by character** when a take is heard | 0.1.19 (a fix) | From 0.1.14 the matcher knew Latin letters only, so every line of such a song was marked *Not sung*: a Japanese song heard 0 of 20 lines; by character, 41 of 48 |
| **A hearing that misses more than half a take's lines marks nothing**, as one that failed | 0.1.19 | A J-rock song in two languages, heard as English, missed 33 of 45 lines, and would have marked them all; the research's worst real take skipped 38% |
| **One shape for every part's label**: a part's name in capitals and what plays in it after a dot, in its own words ("INTRO · synth melody and drum beat"): the label's own note ("Intro - Synth Arpeggio") and a bracketed line naming no part straight after the label ("[Synth melody and drum beat]") both become that note; a blank line beside a label isn't drawn, so every label sits the same space below what's above it (`lyric-lines.ts` › `timeLyrics`) | 0.1.28 | A review of the store pictures: the text model writes an instrumental part either way, and the two shapes, each with a gap after, read like a part whose lyrics were lost |
| **Lit as sung**: once a take is heard, the lit line follows the singing, from every pass the recognizer heard (its first word's start to its last word's end), in the order sung: a part sung again lights again, a line never sung never lights, and a line pressed plays from its first time sung. Until then, and for a take heard before 0.1.23, the line times light the lines once each, in the written order | 0.1.23 | Decided 2026-11-10. ACE-Step's line times assume the written order, one span a line, while the singer goes back to a chorus as often as it likes (*Backlog*); the recognizer's word times are what ACE-Step's were measured against, and its matcher already followed repeats and skips. A repeat shorter than about five words isn't believed (`lyrics_heard.py` › `JUMP`), so a stray echo never moves the lit line |
| **The words come first.** The singing needs about 4.25 s a sung line; a length too short for the lyrics is raised to fit them (in 5-s steps, to the 4-minute cap) and the song says so under its title; past the cap, it says how many lines may not fit. An instrumental's length is never touched | 0.1.13 | A 2:00 song with 39 lines dropped 10 of them without a word (a power user's measurements, 2026-11-10); the rule from 29 real songs' line timings, a lower bound so a chosen length isn't stretched for nothing |

## Next

1. **Do lit lyrics light on time?** (After the hearing is made repeatable.) The truth is JamendoLyrics MultiLang's
   word starts, labeled by people (`huggingface.co/datasets/jamendolyrics/jamendolyrics`). License checked 2026-11-18: the labels are MIT, each song's
   audio and lyrics its own Creative Commons license (`JamendoLyrics.csv` › LicenseType). Only the 22 of 79 songs
   without a non-commercial clause are used (9 English, 6 French, 5 Spanish, 2 German), for measurement only, kept in
   `local/`, never in the repo or the app; separating a no-derivatives song's voice privately shares nothing.

## Later

- **Words lit, not only lines**, in the window and in the LRC and SRT files, beside the karaoke version
  (`export-and-sharing.md` › *Next*): the hearing already has each sung word's time (`lyrics_heard.py` › `Visit`),
  and ACE-Step's timing pass computes them and throws them away.

- A section-tag picker when pasting own lyrics (Mureka, Udio); lyric edits asked for in words, which
  need a local language model.

- **Lyrics written by the person's own model**, after launch. This follows the direction "AI is bring your
  own model" (2026-11-18, as Hub Nexus Write does it):
  - picked from a list, never typed: models already on the computer, found automatically (Ollama, LM Studio); OpenRouter connected in one click on the person's own account; a guided key screen for OpenAI, Anthropic and Google, the key kept on the computer;
  - off until turned on in Settings, and ACE-Step's own text model stays the default;
  - no "Sign in with Claude", which Anthropic's terms forbid;
  - nothing we host.

  The reason is quality: the built-in writer often drifts from the person's idea and refuses about a quarter of its
  writings as repetitive. The trade-off: anything sent to an online model
  leaves the computer, so the app must say so plainly where it's turned on; a model on the computer keeps "nothing
  leaves". Decided after the launch, on whether people ask for better lyrics.

## Backlog

| What | Costs | Goes when |
|---|---|---|
| The recognizer's verdict that a take was heard unreliably (`engine/music_engine/hearing.py` › `UNHEARD_AT_MOST`) counts lines of vocables alone among the unheard, though the window no longer marks them | A take with many vocable lines can lose its whole hearing, and with it its marks and the line times the hearing gives | The vocable rule moved into the engine, which would then mark each line it can't check (a field of `song_heard`'s lines) and leave those out of the count, the window reading that field instead of its own `vocablesOnly` (review, 2026-11-12) |
| Why ACE-Step's line alignment collapses on a third to half of songs (most lines squeezed under 0.8 s; 13–40% on 11-04) is unexplained; since 0.1.19 the recognizer times most of them, and a song heard unreliably too stays untimed | Such a song, 1 of 22 in the two card runs that heard every song, has no lit lines and no *Redo* | Comparing the songs that collapse (length, line count, ad-libs, the length raised for the words in 0.1.13) over a larger run; or always timing from the recognizer where it heard the take reliably |
| The lyrics filter covers nine languages; a song in another (Russian, Dutch, Polish, Swedish, Turkish…) gets only the English list | The text model's words in those languages go unchecked | LDNOOBW's lists for them, reviewed as the nine were (`engine/music_engine/blocked_words/README.md`), when *Report this song* or the beta shows songs in them |
| Lyrics drift off the idea about 4 times in 10 (the 0.6B text model), and a name typed in the idea is kept in under one writing in ten (2026-11-12); an occasion's name box sings it through a line of ours since 0.1.24 (`making-songs.md`) | A weak first take; a name typed in the idea itself lost; *Edit lyrics and remake* fixes both | A subject check with ACE-Step's text encoder, or a stronger text model that fits beside the sound model (rephrasing the idea didn't help) |
| The sound model drops words, skips a part or sings one twice; Simple Mode's lyrics have a copied part or more than 3 choruses 43% of the time | Songs that don't sing all that's on screen (marked since 0.1.14; the lit line follows a repeat since 0.1.23) | Untried: chorus copies whose words differ |
| Quitting within about 20 s of a song, while its lyrics are timed, loses that song's lit lines for good (they can't be timed again); *Restart to update* waits them out, a quit doesn't | No lit lines or *Redo* on that take | Timing from the saved song later, if people hit it |
