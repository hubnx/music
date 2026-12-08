# The player and the library

## What the person needs

To hear a song at once, jump anywhere in it, follow its lyrics, compare its takes, and find any song
they made: without scrolling past one song's lyrics to reach another, or losing the player.

## How rivals do it

ace-step-ui is Spotify-style: a library beside the songs and a player bar at the foot, as Suno's; Suno
shows a song's lyrics as plain text beside its comments, and a waveform only inside its editor; Song
Peak's player has lyrics that follow along and "redo any part". ACE-Step Studio and YuE2 Studio show
karaoke and split parts with mute and solo; Ohm Studio compares takes at matched loudness. Libraries:
Suno has search, filters, a Trash with restore and workspaces, but piles up same-named takes; ElevenMusic
filters by length and tempo; Soundraw labels each track with tempo, key and mood; the Windows studios
delete for good ("no recycle bin", YuE2 #175).

## Decided

| Decision | When | Why |
|---|---|---|
| Side by side, the cards share their height: each column's last card runs to the column's foot; the setup card sits in the middle of the window | 0.1.18 | A review of the store screenshots: the form's card ended 70% of the way down beside two full columns, the box half its row's height first flagged on 2026-11-01; the setup card sat at the top of an empty page |
| A title taken from the idea starts with a capital, as one taken from a sung line does | 0.1.18 | "a calm piano piece for…" sat lowercase among the other titles |
| Every song is a file: FLAC with a small JSON beside it, in a folder the person can open (`~/Music/Songbrew`, changeable in Settings), listed newest first; rename (every take), move a take to the Trash, show in the folder | 0.1.0 | Keeping songs is the opening the rivals leave (`export-and-sharing.md`: Suno caps downloads, Udio allows none) |
| The player seeks: `song://` answers byte ranges, so the slider, a pressed line and another take all land where asked | 0.1.8 | The laptop test: all three fell back to 0:00 |
| The song playing shows moving bars in the list; what's under the mouse responds (rows, lyric lines with ▶, buttons that give under a press) | 0.1.8 | The laptop test: "more interactive" |
| Library writes go one at a time, each record written whole | 0.1.8 | A review: a take's lines could cross a rename, a star or the Trash |
| **Send to your phone**: *Send to your phone…* beside *Save as video* (that song first) and in Settings (the list). The dialog says what the computer will ask (the firewall), offers the network when there's more than one, then shows a QR code and its address. The phone's page: the songs, one row per song; a song plays with its lyrics lit and *Not sung* marked as the window shows them; its MP3 and lyric video are made by the window, as *Save as MP3* and *Save as video* make them, then saved from a link. A notice above the studio while it shares, with *Stop*. It closes after 10 idle minutes; the phone's page says so plainly. No guest-network or VPN trouble goes unexplained. Built to its security design (`app/electron/phone-*.ts`, `app/src/phone-view.ts`, `app/src/phone/`); checked by `app/tests/phone-server.test.ts` and `app/scripts/check-phone.ts` | 0.1.40 | A phone gets the songs with no app, no account and no cloud. Real iPhones and macOS 15's local-network question are unverified until the beta's first reports |

## The layout (0.1.11, 2026-11-10, from the study)

The laptop test: "the lyrics and player and the songs I made all in one list I need to scroll all the
way". Suno and ace-step-ui both keep a player bar at the foot and the list apart from the song.
Decided and built:

| Decision | Why |
|---|---|
| **Three regions that scroll on their own** from 1100 px: *Make a song* (the widest, so its button is in view at 1280×800), the song (title, buttons, the strip of parts, the lyrics), *Your songs*. From 821 px the song and the list share one scrolling column; below, everything stacks and the page scrolls. The same words and controls at every size | The long column; the form's button must never be below the fold |
| **A player bar fixed at the window's foot** (`app/src/player-bar.ts`): the title and take, play, the time, the song's shape to seek on (its loudness, bar by bar, decoded once per song: `waveform.ts`), the volume. A slider over the drawing takes the mouse, the keyboard and screen readers. In a narrow window the title takes its own row | Suno's and ace-step-ui's bars; never scrolled away |
| **The strip of parts** above the lyrics: blocks sized to each part's length, the one being sung marked, pressing one plays from it. Its *Redo* stays beside the part's label in the lyrics. Parts that need more than one row go into an even grid instead (0.1.29) | The song's shape at a glance; one control does one job. On two rows, each row stretched its own blocks, a wide Bridge beside a narrow Chorus 3, seen in both stores' pictures (2026-11-12) |
| **Each song row** shows length, tempo, key and date; a search box above the list finds titles, ideas and lyrics | Soundraw's labels, ace-step-ui's search |
| **"How it was made"** under the lyrics: the app and version, the idea, style, tempo and key, and the rights line; the JSON beside the song keeps the seed and settings too | The record Donna sells as "Proof of Creation"; platforms' AI labels |
| The form says "sung as you wrote them" under *Use my own lyrics*; the lyrics choices sit in one row | `lyrics.md` › *Decided*; room for the button |
| Nothing moves without a reason written here | Suno's redesigns every few weeks are among its users' top complaints |

Checked by `app/scripts/check-app.ts` (the bar seeks and stays at the foot with no page scroll, a part
pressed plays from it, the search filters) and the screenshots at four sizes, light and dark.

## Next

- **The screen-reader pass, done 2026-11-30 from Chromium's accessibility tree** (`app/scripts/check-accessibility.ts`,
  the tree VoiceOver and Narrator read; real VoiceOver would take the screen and the speakers, so the beta's users hear
  it first): on setup, the studio, Restyle, Report, Send to your phone, Settings, feedback and the licenses, every
  control is named, Tab reaches each in reading order (printed to `local/accessibility/tab-order.md`), never lands on
  something hidden, always shows its ring, stays in an open dialog, and each name holds its control's own words
  (WCAG 2.5.3). It found two faults, both fixed: the best take first's extra take, redrawn in place, dropped a keyboard
  user's focus to the window's top (now kept: `src/dom.ts` › `redrawKeepingFocus`, proven failing without it), and
  *Redo with new music*'s spoken name split its own words. ElevenMusic is praised by blind users; Udio drew VoiceOver
  complaints. Left: a real screen reader's ear on the live region (`studio-view.ts` › `announcer`), whose text
  changing `check-best-take.ts` checks.

## Later

- Play the next song in the list when one ends (no radio, no feed); select several for a ZIP or the
  Trash; a *not heard yet* marker on new takes and an *Archived* shelf before the Trash (SongForge);
  folders, if libraries grow.
- **A sing-along screen** (small): the lyrics full screen, lit as sung, for a party or a TV, with the karaoke
  version (an idea of 2026-11-12 that no rival has yet).
- A phone app stays *Never* while no phone can make songs; *Send to your
  phone* (*Decided*) reaches the phone without one. Syncing needs no account of ours: Settings › Songs folder accepts a
  folder in iCloud Drive, OneDrive or Dropbox.

## Backlog

| What | Costs | Goes when |
|---|---|---|
| The main process handles the engine's events one at a time; a file call that hangs (a songs folder on a network drive gone away) holds the rest | The app waits on that song | A time limit on filing, if it's ever seen |
