// The flashcard box's text rules, apart from its interface so they can be tested.
import { clozeEdit } from '../shared/live-editor.mjs';

export const BLANK = /(\{\{c\d+::)([\s\S]*?)((?:::[\s\S]*?)?\}\})/g;

/** What hiding does at a selection: hides the words (the word at the cursor when nothing is chosen), or shows again a
 *  blank it touches. Returns the change, or null when there is nothing there. Pure, for tests. */
export function blankEdit(text, from, to) {
  for (const match of text.matchAll(BLANK)) {
    const end = match.index + match[0].length;
    if (from < end && to > match.index || from === to && from >= match.index && from <= end) return { from: match.index, to: end, insert: match[2], anchor: match.index + match[2].length };
  }
  if (from === to) {
    from -= /[\p{L}\p{M}\p{N}'’-]*$/u.exec(text.slice(0, from))[0].length;
    to += /^[\p{L}\p{M}\p{N}'’-]*/u.exec(text.slice(to))[0].length;
  }
  const chosen = text.slice(from, to), words = chosen.trim();
  if (!words) return null;
  from += chosen.indexOf(words);
  const edit = clozeEdit(text, from, from + words.length);
  return { from: edit.from, to: edit.to, insert: edit.insert, anchor: edit.from + edit.insert.length };
}

/** Words from a PDF or a web page: a word broken over two lines is joined, and lines run on. */
export const flowing = text => text.replace(/(\p{L})-\s*\n\s*(?=\p{Ll})/gu, '$1').replace(/\s*\n\s*/g, ' ').trim();
