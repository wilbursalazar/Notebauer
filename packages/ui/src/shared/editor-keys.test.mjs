import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditorState } from '@codemirror/state';
import { NAMED_FORMATS, editorKeys, tidyMarks } from './live-editor.mjs';

// A card's text with | where the caret is; what a command leaves, written the same way.
const editor = text => {
  const at = text.indexOf('|');
  const view = { composing: false, state: EditorState.create({ doc: text.replace('|', ''), selection: { anchor: at }, extensions: [tidyMarks].filter(Boolean) }),
    dispatch(...specs) { view.state = view.state.update(...specs).state; } };
  return Object.assign(view, {
    type(words) { const { from, to } = view.state.selection.main; view.dispatch({ changes: { from, to, insert: words }, selection: { anchor: from + words.length }, userEvent: 'input.type' }); return view; },
    press(name) { NAMED_FORMATS[name](view); return view; },
    go(step) { view.dispatch({ selection: { anchor: view.state.selection.main.head + step }, userEvent: 'select' }); return view; },
    shown() { const { doc, selection } = view.state; return `${doc.sliceString(0, selection.main.head)}|${doc.sliceString(selection.main.head)}`; },
  });
};

test('the same key ends italics or bold that it began', () => {
  assert.equal(editor('see |').press('italic').type('Guard').press('italic').type(', next').shown(), 'see *Guard*, next|');
  assert.equal(editor('see |').press('bold').type('Guard').press('bold').type(', next').shown(), 'see **Guard**, next|');
  assert.equal(editor('see |').press('highlight').type('Guard').press('highlight').type(', next').shown(), 'see ==Guard==, next|');
  assert.equal(editor('*a* and **b|** c').press('bold').shown(), '*a* and **b**| c');
  assert.equal(editor('* item *b|*').press('italic').shown(), '* item *b*|', 'a bullet is no italic mark');
});
test('italics inside bold are begun, not taken for its end', () => {
  assert.equal(editor('**bold |**').press('italic').type('x').press('italic').shown(), '**bold *x*|**');
  assert.equal(editor('a *b* |').press('italic').shown(), 'a *b* *|*');
  assert.equal(editor('a *|*').press('italic').shown(), 'a |');
});
test('a space left at the end goes outside the marks, or they would not hide', () => {
  assert.equal(editor('see |').press('italic').type('Guard, ').press('italic').type('next').shown(), 'see *Guard,* next|');
  assert.equal(editor('see |').press('italic').type('Guard, ').go(1).type('next').shown(), 'see *Guard,* next|');
  assert.equal(editor('see |').press('bold').type('Guard, ').go(1).go(1).type('next').shown(), 'see **Guard,** next|');
  assert.equal(editor('see 2 * 3 *|').type('4').shown(), 'see 2 * 3 *4|', 'other asterisks are left alone');
});

test('the editor leaves ⌥⌘↓ to Continue, which makes the next Zettel', () => {
  assert.ok(!editorKeys.some(({ key }) => /^Mod-Alt-Arrow(Up|Down)$/.test(key ?? '')));
  assert.ok(editorKeys.some(({ key }) => key === 'Alt-ArrowDown') && editorKeys.some(({ key }) => key === 'Mod-a'));
});
