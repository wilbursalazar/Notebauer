// A small writing field for the flashcard box: plain Markdown, with a cloze card's hidden words drawn as blanks
// instead of {{c1::…}}.
import React, { useEffect, useImperativeHandle, useRef } from 'react';
import { defaultKeymap, history, historyKeymap, isolateHistory } from '@codemirror/commands';
import { EditorState, Prec } from '@codemirror/state';
import { Decoration, EditorView, keymap, placeholder, ViewPlugin } from '@codemirror/view';
import { fallbackMenu } from '../shared/blocks-editor.mjs';
import { spellingItems } from '../shared/spelling.mjs';
import { BLANK, blankEdit } from './flashcard-text.js';

const hidden = Decoration.replace({}), blank = Decoration.mark({ class: 'flash-blank' });
const draw = state => {
  const ranges = [];
  for (const match of state.doc.toString().matchAll(BLANK)) {
    const from = match.index + match[1].length, to = from + match[2].length;
    ranges.push(hidden.range(match.index, from));
    if (to > from) ranges.push(blank.range(from, to));
    ranges.push(hidden.range(to, to + match[3].length));
  }
  return Decoration.set(ranges);
};
const blanks = ViewPlugin.fromClass(class {
  constructor(view) { this.decorations = draw(view.state); }
  update(update) { if (update.docChanged) this.decorations = draw(update.state); }
}, { decorations: plugin => plugin.decorations,
  provide: plugin => EditorView.atomicRanges.of(view => (view.plugin(plugin)?.decorations ?? Decoration.none).update({ filter: (_from, _to, value) => value === hidden })) });

export function hideWords(view) {
  const { from, to } = view.state.selection.main;
  const edit = blankEdit(view.state.doc.toString(), from, to);
  if (edit) view.dispatch({ changes: { from: edit.from, to: edit.to, insert: edit.insert }, selection: { anchor: edit.anchor }, annotations: isolateHistory.of('full'), userEvent: 'input.format' });
  view.focus();
  return true;
}

/** `initial` is read once; `change` gets the text as it is written. `select` starts with everything chosen, ready to reword. */
export const FlashcardField = React.forwardRef(function FlashcardField({ label, hint, initial, change, cloze, select, focus }, ref) {
  const parent = useRef(null), view = useRef(null), latest = useRef(change);
  latest.current = change;
  useImperativeHandle(ref, () => ({ hide: () => hideWords(view.current), focus: () => view.current.focus() }), []);
  useEffect(() => {
    const editor = view.current = new EditorView({ parent: parent.current, state: EditorState.create({ doc: initial, extensions: [
      history(), EditorView.lineWrapping, placeholder(hint ?? ''), blanks,
      EditorView.contentAttributes.of({ 'aria-label': label, spellcheck: 'true' }),
      EditorView.domEventHandlers({ contextmenu(event, target) {
        const spelling = spellingItems(event, target);
        if (spelling.length) fallbackMenu(event, spelling);
        return spelling.length > 0;
      } }),
      // ⌘↩ saves the flashcard (the box listens); here it would add a line. ⇧⌘C hides words.
      Prec.highest(keymap.of([{ key: 'Mod-Enter', run: () => true }, { key: 'Mod-Shift-c', run: target => cloze ? hideWords(target) : true },
        { key: 'Tab', run: () => false }])),
      keymap.of([...defaultKeymap, ...historyKeymap]),
      EditorView.updateListener.of(update => { if (update.docChanged) latest.current(update.state.doc.toString()); }),
    ] }) });
    if (select) editor.dispatch({ selection: { anchor: 0, head: editor.state.doc.length } });
    if (focus) editor.contentDOM.focus({ preventScroll: true });
    return () => editor.destroy();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="flash-field" ref={parent} />;
});
