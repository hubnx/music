/**
 * Text set on a drawn picture: a saved song's cover (cover-art.ts) and its lyric video's frames
 * (lyric-video-render.ts). One title's color, and one way to break a line to a width.
 */

/** One title, one color, every time: the same song's cover and video share it. */
export function titleHue(title: string): number {
  return [...title].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)!) % 360, 7);
}

/** Text in at most `most` lines that fit (`fits`: a candidate line's measured width check): broken between words,
 * and between letters in a word wider than a line, as a Chinese or Japanese line with no spaces is; one too long ends
 * in an ellipsis (review, 2026-11-04). */
export function wrapText(text: string, fits: (candidate: string) => boolean, most = Number.POSITIVE_INFINITY): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const longer = line ? `${line} ${word}` : word;
    if (fits(longer)) {
      line = longer;
    } else if (fits(word)) {
      lines.push(line);
      line = word;
    } else {
      if (line) lines.push(line);
      line = "";
      for (const letter of Array.from(word)) {
        if (line && !fits(line + letter)) {
          lines.push(line);
          line = "";
        }
        line += letter;
      }
    }
  }
  if (line) lines.push(line);
  if (lines.length <= most) return lines;
  let last = lines[most - 1]!;
  // Whole words off the end where there are spaces, letters where there are none.
  while (last && !fits(`${last}…`)) last = last.includes(" ") ? last.slice(0, last.lastIndexOf(" ")) : Array.from(last).slice(0, -1).join("");
  return [...lines.slice(0, most - 1), `${last.trimEnd()}…`];
}
