# Privacy and rights

The pages people read: the site's `/privacy/` and `/terms/`.

## What the person needs

To know their songs, lyrics and ideas stay on their computer; what does leave it, and when; and
what they may do with the songs they make.

## How rivals do it

The closed apps take rights: Suno a perpetual license to your "likeness, voice rights" (Italy is
investigating), Mureka ownership of free songs and an irrevocable license to all, Udio ownership of
the output (unverified); Google watermarks every song (SynthID), and Suno too since 2026-08-06, forbidding its removal. The free local apps keep songs on the
computer, but ACE-Step Studio and YuE2 Studio send usage statistics unless turned off;
MusicGPT trains on and
markets with its users' songs; Comfy Desktop pre-ticks usage data. The standard we can't match yet:
Stable Audio publishes its training data (1.28M licensed and Creative Commons recordings) and gives a
commercial license on every plan.

## Decided

| Decision | When | Why |
|---|---|---|
| **What leaves the computer, and only then**: setup's downloads (Python and its packages through uv; the models from Hugging Face, or ModelScope; the speech recognizer's weights from Hugging Face on a Mac and from OpenAI's servers on Windows and Linux, since 0.1.14); the example songs, streamed from the site only when one is pressed (0.1.26); update checks, by copies downloaded from the site; feedback, when sent. No account, analytics or tracking in the app | 0.1.0; updates 0.1.7; feedback 0.1.9; the recognizer 0.1.14 | Nothing else leaves the computer, and the app says so where it matters |
| Update checks carry no identifier: electron-updater's random id per install (`x-user-staging-id`) is sent as `none` | 0.1.7 | Staged roll-outs aren't used, so the id would only tell installs apart |
| The libraries ACE-Step brings are told not to report use (Hugging Face, Gradio, `DO_NOT_TRACK`) | 2026-11-05 | Nothing leaves the computer that the privacy page doesn't list |
| **Rights, in one wording (the app's, also on the site)**: "Your songs are yours to use, commercially too"; the app claims nothing and adds no watermark. We promise the file, never copyright: ACE-Step's makers haven't said what music it learned from | 0.1.4 | Against the rivals' rights grabs, without promising what we can't know |
| The code: AGPL-3.0 at launch; others' copyleft parts kept as their own files | 2026-10-30; 2026-11-05 | Others' copyleft parts stay their own files, loaded at run time, as Electron's own FFmpeg does in every Electron app in both stores |

## Open

- What ACE-Step's model terms let people do with their songs, and what it learned from (its README
  doesn't say, 2026-10-31). On 2026-11-09 a team member wrote that the weights' MIT license file is
  coming and that outputs "can be used commercially" (Hugging Face discussion #27); the model card claims
  licensed, public-domain and synthetic music, naming no source. Answered before the beta.
