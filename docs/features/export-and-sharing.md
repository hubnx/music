# Export and sharing

## What the person needs

Their song as a file they can use anywhere, and a way to show it to people, ideally one that tells
others where it was made.

## How rivals do it

Suno caps downloads at 0–60 a month and Udio allows none; Soundraw's WAV costs $35.99 a month.
Phone-shaped lyric videos are the sharing loop for Suno, Gemini, Flow Music and ACE-Step Studio;
Mureka and ElevenMusic watermark them on
free plans, Jukebox charges about $19.99 a video ("for a video that has a fraction of audio"). Donna sells
a "Proof of Creation" for $16.99 and Mubert a license certificate: people want a record of how a song was
made.

## Decided

| Decision | When | Why |
|---|---|---|
| Save as MP3 or WAV, uncapped; the MP3 carries the title, the lyrics and a drawn cover in its tags | 0.1.0, tags 0.1.4 | Files on your disk, no cap; tags asked for in rivals' trackers |
| **The timed lyrics as LRC and SRT files**: *Save lyrics as LRC* and *Save lyrics as SRT* under the song's save buttons once its lines are timed; a line each time it's sung, in the order sung, from what the take was heard singing where it was heard (so a chorus sung again is there again), else from its line times; LRC clears a line before a pause of more than 2 s, as the window does, and an SRT cue never runs into the next (`app/src/lyric-files.ts`) | 0.1.27 | YuE2 Studio's users asked (#153); video editors take SRT, players light LRC. A line at a time for now: a word's time needs the engine to keep the word times it computes (*Next*) |
| **Save as video**: a phone-shaped MP4 of the whole song, its lines lit as sung (each time it's sung, a line marked *Not sung* never lit), the song's colors with a slow drift, an optional "Made with Songbrew · music.hubnx.com/v" tag (on by default), 720×1280 or 1080×1920; drawn on a canvas and encoded offline by WebCodecs (H.264; AAC on the Mac and Windows, the app's MP3 on Linux, which has no AAC encoder, said in the dialog before), packed by Mediabunny 1.65.2 (MPL-2.0), saved where the person picks, as every copy is; progress and a Cancel that keeps nothing (`app/src/lyric-video*.ts`; checked by `app/scripts/check-lyric-video.ts` here and on GitHub's Ubuntu and Windows, `.github/workflows/song-checks.yml`). `/v` sends home uncached and the site's own count includes its visits | 0.1.38 | The launch's sharing loop; Suno's and Mureka's are paid or watermarked, ours free and the tag optional. A 60-s video takes 73 s on this Intel Mac, 8–12 s on GitHub's machines. iPhone playback of Linux's MP3 sound unverified until a phone reports |
| lamejs (LGPL-3.0), which saves the MP3s, ships as its own file beside the window's, unchanged and with its license, outside the app's archive; the MP3 worker loads it at run time, and the build fails if a bundle carries a copy (`app/vite.config.ts`) | 0.1.10, 2026-11-10 | Copyleft parts others wrote stay their own files, loaded at run time; LAME's own note: "Link to LAME as separate jar" |

## Next

- **A karaoke version and the vocals alone**: a separate splitting model (Demucs, MIT, fast for four
  parts; 100–300 MB, est.), uncapped (ElevenMusic gives 5 splits a day; Suno charges 50 credits); words lit one by
  one beside it (`lyrics.md` › *Later*).

## Later

- Opus or AAC, or a slice of a take as WAV, if people ask (Song Creator Pro, ElevenMusic).
- Small ones, from the ideas of 2026-11-12 that no rival has yet: **a finished
  song's key and tempo** shifted into a singer's range or a video's pace, without the model; **loudness ready for
  streaming**, exports leveled with a limiter; **a ringtone or a short clip**, the chorus cut to 30 seconds from
  its known times; **a clean version**, strong words replaced, if asked (the filter exists for written lyrics).
- **A song recipe**, test first: a small file with the idea, words, style, seed and model, so anyone with Songbrew
  makes the same song, sharing without servers; measured first in a release's card run, as the same seed may not give the same song on
  another card.
