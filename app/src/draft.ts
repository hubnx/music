/**
 * The make-a-song form, kept across restarts, so a quit never loses a person's idea or lyrics (a
 * rival's users must paste theirs again after every restart: ACE-Step Studio #54).
 * Kept in the window's own storage on this computer, and nowhere else.
 */
export interface Draft {
  idea: string;
  lyricsChoice: string;
  myLyrics: string;
  length: string;
  name: string;
  occasion: string; // the occasion picked (words.ts › occasions' label), whose line the name goes into; "" for none
}

const KEY = "draft";

export function readDraft(): Draft | null {
  try {
    const draft = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Draft> | null;
    return draft && typeof draft.idea === "string" && typeof draft.myLyrics === "string"
      ? { idea: draft.idea, lyricsChoice: String(draft.lyricsChoice ?? ""), myLyrics: draft.myLyrics, length: String(draft.length ?? ""),
        name: String(draft.name ?? ""), occasion: String(draft.occasion ?? "") }
      : null;
  } catch (error) {
    console.warn("draft_unreadable", error); // the form starts empty, as before
    return null;
  }
}

export function keepDraft(draft: Draft): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(draft));
  } catch (error) {
    console.warn("draft_not_kept", error); // storage full or blocked: the form still works
  }
}
