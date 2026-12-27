// Fixes for a misspelled word, for an editor's right-click menu. The words come from the system's own checker, the
// one that draws the red underline; where there is none (the phone has its own), nothing is offered.
import { syntaxTree } from '@codemirror/language';

const LETTER = /[\p{L}\p{M}]/u;

/** The word at an offset of a line, with the apostrophes inside it, or null. */
export function wordIn(line, offset) {
  const part = at => LETTER.test(line[at] ?? '') || (/['’]/.test(line[at] ?? '') && LETTER.test(line[at - 1] ?? '') && LETTER.test(line[at + 1] ?? ''));
  let from = offset, to = offset;
  while (from > 0 && part(from - 1)) from--;
  while (part(to)) to++;
  return to > from ? { from, to, word: line.slice(from, to) } : null;
}

/** Where `words`, at `from` of the text `before`, are now: a save may rewrite the header above them. -1 if they changed. */
export function wordsNow(state, before, from, words) {
  for (const at of [from, from + state.doc.length - before.length]) if (at >= 0 && state.sliceDoc(at, at + words.length) === words) return at;
  return -1;
}

/** Menu items for the word under the pointer: its fixes, and Add to Dictionary. Empty if it is spelled well. */
export function spellingItems(event, view, speller = globalThis.window?.notebauer?.universal) {
  if (!speller?.spelling || view.state.readOnly) return [];
  const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
  if (pos == null) return [];
  const line = view.state.doc.lineAt(pos);
  const found = wordIn(line.text, pos - line.from);
  if (!found) return [];
  for (let node = syntaxTree(view.state).resolveInner(pos, -1); node; node = node.parent) if (/Code|URL|Math|HTML/.test(node.name)) return [];
  const fixes = speller.spelling(found.word);
  if (!fixes) return [];
  const { doc } = view.state;
  return [
    ...(fixes.length ? fixes.slice(0, 5).map(fix => ({ label: fix, run() {
      const from = wordsNow(view.state, doc, line.from + found.from, found.word);
      if (from >= 0) view.dispatch({ changes: { from, to: from + found.word.length, insert: fix }, selection: { anchor: from + fix.length }, userEvent: 'input.replace' });
      view.focus();
    } })) : [{ label: 'No Suggestions', disabled: true, run() {} }]),
    { label: 'Add to Dictionary', async run() {
      await speller.learnWord(found.word);
      // The underline is drawn when a word is checked, so the word is checked again.
      view.contentDOM.spellcheck = false; requestAnimationFrame(() => { view.contentDOM.spellcheck = true; });
      view.focus();
    } },
  ];
}
