// A card made from a passage in the Reader is named by the thought written under it, as on the Mac (core/passage-card.ts). Only cards
// made since the app opened: a title typed by hand, or an older card's, is never changed.
import { thoughtPlace, thoughtTitleEdit } from '@notebauer/core/passage-card.ts';

const made = new Map(); // card id → the title the passage gave it

export const madeFromPassage = card => { made.set(card.id, { title: card.title, fresh: true }); };
export const cardMoved = (from, to) => { if (made.has(from)) { made.set(to, made.get(from)); made.delete(from); } };

/** The caret's place when the new card is first opened: where the thought goes. */
export function placeForThought(id, text) {
  const card = made.get(id);
  if (!card?.fresh) return null;
  card.fresh = false;
  return thoughtPlace(text);
}

/** Names the card once the caret has left the thought, or when the card is being left. */
export function nameFromThought(id, editor, leaving = false) {
  const given = id && made.get(id);
  if (!given) return;
  const edit = thoughtTitleEdit(editor.text(), given.title, leaving ? null : editor.selectionRange().to);
  if (!edit) return;
  made.delete(id);
  editor.changeMetadata(edit);
}
