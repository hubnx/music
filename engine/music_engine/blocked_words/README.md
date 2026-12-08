# The lyrics filter's word lists

Read by `../lyrics_filter.py`, which keeps slurs, strong profanity and explicit sexual terms out of the
lyrics the AI writes (`docs/features/lyrics.md` › *Decided*; a person's own lyrics never pass through it).

**Source**: the [List of Dirty, Naughty, Obscene, and Otherwise Bad Words](https://github.com/LDNOOBW/List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words)
at commit `5faf2ba42d7b1c0977169ec3611df25a3c08eb13`, by Shutterstock and its contributors, under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The site's About page credits it among the
licenses.

**Changed** (2026-11-11), as CC BY 4.0 asks us to say:

- **Taken out**: entries whose everyday meaning would cut innocent lines from a song, and mild words the
  stores' age ratings allow. In English: "ass", "sexy", "suck", "tit"
  (as in tit for tat), "hardcore" (a music genre), "girl on" (as in "girl on fire"), "tied up", "tainted
  love" and the like. In Chinese, Japanese and Korean, which the filter matches anywhere in a line, every
  entry that is also part of an everyday word: 性 (as in 女性, woman), 激情 (passion), 做爱 (inside
  做爱情的, love's), 嫌い (dislike), 女の子 (girl), 誘惑 (temptation), 미친 (crazy), 보지 (inside 보지 마,
  don't look), and so on. What's left in each file is only ever vulgar.
- **Added**: forms the source lacks (plurals that move an accent, such as Spanish *cabrones*; German
  *scheisse*; Portuguese *buceta*), and in English a few slurs (*retard*, *dyke*, *gook*). Endings and
  plurals are matched by the code, not listed.
- **Languages**: English, Spanish, French, German, Italian, Portuguese, Chinese, Japanese and Korean.
  English applies to every song, as the text model mixes English into every language. The source's other
  languages need the same review before use (`docs/features/lyrics.md` › *Backlog*).

**Widening it**: a report through *Report this song* that names a word the filter let through adds it to
its language's file in the next release.
