# Feedback and support

## What the person needs

To tell us something is wrong, or what they'd like, from wherever they are (the app or the site), in
a minute; to get a reply if they want one; and to send nothing they haven't seen.

## How rivals do it

The closed apps send people to a help center and a support address, and their complaints end up on
Trustpilot. The free local apps take
reports as GitHub issues, which needs an account; ACE-Step Studio also sends usage statistics unless
turned off. Hub Nexus's own hubnx.com and Finger Trainer (`typing`) have a form in the product, with an
optional picture of the window.

## Decided

| Decision | When | Why |
|---|---|---|
| **Send just my numbers**, from 0.1.34: a button on the first week's check-in, the main one, and a quiet copy in Settings › *Feedback*, that shows the whole message (the fixed subject *First-week numbers*, the first week's songs and takes, setup's running time and runs, the computer, the copy and version) and sends it as feedback only when pressed (`app/src/numbers-view.ts`, `app/electron/feedback.ts` › `numbersMessage`). Setup's time is its running time summed over its runs, never the clock's (`app/electron/setup-time.ts`), and a report's details carry it too. From 0.1.35 it also says how long a song takes here (the middle of the last five whole takes, scaled to 3 minutes: measured times per chip from the beta, in place of the 0.1.7 Mac estimate the listings quote) and the best take first's counts (extra takes, offers, plays, lines gained); *Fix this line*'s join when it ships | 2026-11-14 | The beta's rule can only be read from people who answer, and a written answer is rarely sent; one press keeps "nothing leaves by itself" (the privacy page says what it sends) |
| **One form, sent to Hub Nexus**: *Send feedback* in the app (Settings and the setup screen) and the site's `/feedback/` post to hubnx.com's feedback route, which mails each report with hubnx.com's own mail (SES). It asks for a problem or an idea, the message, and an email only for a reply | 0.1.9, 2026-11-05 | Feedback works as hubnx.com's own does, mailed through its SES; one route and one mailbox for every Hub Nexus app, and nothing new to pay for |
| Details are optional and shown exactly as they'll be sent. Every report carries the app's version, the system, the chip, the language and the theme; ticked, also memory, how setup stands, warnings, and the last song's length and time to make. Never a song, its lyrics, idea or title | 0.1.9 | The privacy page's promise: "never your songs, lyrics or descriptions" |
| **Every report becomes an issue** in Hub Nexus's private feedback tracker, labeled with the app's name; reports are read twice a week and each is closed by its fix's commit. Real people's reports decide what's fixed first | 2026-12-03 | Hub Nexus's rule for every product: feedback visible everywhere and landing in one place |
| A copy run from the repo (dev, the checks) sends only dry runs (`?dryRun=1`: every check, nothing kept, mailed or counted) | 0.1.9 | Tests never write to production |
| **The end of the app's logs in a report**, when its details are ticked, after them and shown first: `app.log` (the main process's errors, written since 0.1.30), `install.log` and `engine.log`, each its newest lines within a share of the route's 64 KB; a song file's path shows as `<a song's file>`, every line holding four words in a row of a song's title, idea, caption or lyric line (or a shorter one whole) is left out and counted, and any home folder shows as ~ (`app/electron/feedback-logs.ts`). These are best efforts, which is why the person sees all of it before sending. ACE-Step's own info lines, which printed each song's idea, caption and lyrics into `engine.log`, are turned off at the engine, and its tracebacks no longer print their frames' values (`engine/music_engine/__main__.py` › `_quiet_ace_step`). A failed setup's screen offers *Send the log*: the form opens with it ticked, *Something's wrong* picked and the message begun | 0.1.30 | A report of a failed setup or a stuck update said nothing of why; Pinokio's *Get Help* attaches logs. The route takes the full 64 KB (`app/scripts/check-feedback.ts`, a dry run) |
| **The copy named, and the first week counted**: a report's details say where the copy came from (the website, the Microsoft Store, the Mac App Store) and how many songs and takes the first week made (counted from the first setup on a library with no songs; a copy set up earlier isn't counted); once seven days have passed, a strip asks once how it's going, *Tell us* opening the form with the details ticked (`app/electron/first-week.ts`, `app/src/check-in.ts`) | 0.1.30 | A store copy runs and updates differently (inside its package, in its sandbox). The beta's measure needs the count, and the app sends nothing by itself |
| **Report this song** beside each song: the feedback form with only a message and an address, sent with the subject "A song report" (no title, lyrics or style); the privacy page says so | 2026-11-05, built 0.1.16 | Microsoft's policy 11.16 wants a way to report content, and action on reports; "never" stays true. hubnx.com's route takes it (`app/scripts/check-feedback.ts`, a dry run) |
| **A picture of the window in feedback**, from 0.1.54: taken of the app's own window just before the form opens (Electron's `capturePage`, bounded to 1.5 s, after the closing dialog has left the screen), only for ordinary feedback, never a song's or a failure's report; shown in the form with its box unticked and a warning that it can show titles and lyrics; held only in memory by the main process and sent only with that same opening's id (`app/electron/feedback-handlers.ts`); the privacy page says so, naming the version until it ships | 2026-12-20 | A report of something that looks wrong arrives with what the person saw, as hubnx.com's and Finger Trainer's do. Failure reports carry the logs, which already say what failed, and their window most likely shows lyrics, so they get none |

## Backlog

| What | Costs | Goes when |
|---|---|---|
