import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditorSelection, EditorState } from '@codemirror/state';
import { clozeEdit, NAMED_FORMATS } from './live-editor.mjs';

const apply = (text, edit) => text.slice(0, edit.from) + edit.insert + text.slice(edit.to);

test('⌘⇧C wraps the selection as the next cloze; ⌘⌥⇧C reuses the last number', () => {
  const text = 'Nicaea was called by Constantine in 325.';
  const first = clozeEdit(text, 21, 32);
  const once = apply(text, first);
  assert.equal(once, 'Nicaea was called by {{c1::Constantine}} in 325.');
  assert.equal(once.slice(first.anchor, first.head), 'Constantine');
  const at = once.indexOf('325');
  assert.equal(apply(once, clozeEdit(once, at, at + 3)), 'Nicaea was called by {{c1::Constantine}} in {{c2::325}}.');
  assert.equal(apply(once, clozeEdit(once, at, at + 3, true)), 'Nicaea was called by {{c1::Constantine}} in {{c1::325}}.');
});

test('with nothing selected the gap is empty and the cursor lands inside it', () => {
  const edit = clozeEdit('{{c4::a}} and ', 14, 14);
  assert.equal(edit.insert, '{{c5::}}');
  assert.equal(edit.anchor, 14 + '{{c5::'.length);
  assert.equal(clozeEdit('plain', 0, 0, true).insert, '{{c1::}}');
});

// Without a view: the state and a dispatch are all the format commands use.
function format(name, text, from, to) {
  const view = { state: EditorState.create({ doc: text, selection: EditorSelection.single(from, to) }), composing: false,
    dispatch(spec) { view.state = view.state.update(spec).state; } };
  NAMED_FORMATS[name](view);
  const { from: start, to: end } = view.state.selection.main;
  return [view.state.doc.toString(), view.state.sliceDoc(start, end)];
}

test('math and the other marks go inside spaces at the edges of a selection (13 Dec)', () => {
  const text = 'this is a 3 + 4 test';
  assert.deepEqual(format('math', text, 9, 16), ['this is a $3 + 4$ test', '3 + 4']);
  assert.deepEqual(format('bold', text, 9, 16), ['this is a **3 + 4** test', '3 + 4']);
  assert.deepEqual(format('math', 'this is a $3 + 4$ test', 11, 16), [text, '3 + 4']);
  assert.deepEqual(format('bold', 'a  b', 1, 3), ['a**  **b', '  ']);
});
