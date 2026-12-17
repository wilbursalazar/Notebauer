// A save can add metadata above the text being edited (Swift's kaster_filename, a new card's
// card_id). Like Swift's replaceEditorText, the editor takes the saved header, so the next save
// doesn't take it away again, but only when the header it sent hasn't been edited meanwhile.
const HEADER = /^---[ \t]*\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\n|$)/;
export const headerOf = text => HEADER.exec(text)?.[0] ?? '';

/** The edit that gives `current` (the editor now) the header `saved` got, or null. Texts use \n. */
export function savedHeaderEdit(sent, saved, current) {
  if (sent === saved) return null;
  const sentHeader = headerOf(sent), savedHeader = headerOf(saved);
  if (sent.slice(sentHeader.length) !== saved.slice(savedHeader.length)) return null;
  if (!current.startsWith(sentHeader) || headerOf(current) !== sentHeader) return null;
  return { from: 0, to: sentHeader.length, insert: savedHeader };
}
