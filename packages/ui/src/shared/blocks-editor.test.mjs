// The block layer's editor rules (shared/blocks-editor.mjs), run on CodeMirror state without a page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CompletionContext } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { BLOCK_CHOICES, leaveEmptyItem, slashCompletion } from './blocks-editor.mjs';

/** A stand-in view: the state, and dispatch applying the transaction to it. */
function viewOf(doc, anchor = doc.length) {
  const view = { state: EditorState.create({ doc, selection: { anchor } }) };
  view.dispatch = spec => { view.state = view.state.update(spec).state; };
  return view;
}

test('"/" at the start of a line offers every block, filtered by what follows', () => {
  const at = text => slashCompletion(new CompletionContext(EditorState.create({ doc: text }), text.length, false));
  // Without an image picker or a diagram sheet (blocks({ pickImage, openDiagram })) there is no Image or Diagram choice.
  assert.deepEqual(at('Intro\n\n/').options.map(option => option.label), BLOCK_CHOICES.filter(choice => !['image', 'diagram'].includes(choice.kind)).map(choice => choice.label));
  assert.deepEqual(at('/ima').options, []);
  assert.deepEqual(at('/dia').options, []);
  assert.deepEqual(at('Intro\n\n/hab').options.map(option => option.label), ['Habit tracker']);
  assert.deepEqual(at('  /to').options.map(option => option.label), ['To-do', 'Toggle']);
  assert.deepEqual(at('  /todo').options.map(option => option.label), ['To-do']);
  assert.equal(at('Some text /'), null, 'not in the middle of a line');
  assert.equal(at('https://a/b'), null);
});

test('choosing a block replaces the slash and sets it apart from the text around it', () => {
  const view = viewOf('Intro\n/\nAfter');
  const context = new CompletionContext(view.state, 7, false);
  const result = slashCompletion(context);
  result.options.find(option => option.label === 'Table').apply(view, result.options[0], result.from, result.to);
  assert.equal(view.state.doc.toString(), 'Intro\n\n|     |     |\n| --- | --- |\n|     |     |\n\nAfter');
  const list = viewOf('- one\n/');
  const listResult = slashCompletion(new CompletionContext(list.state, list.state.doc.length, false));
  listResult.options.find(option => option.label === 'To-do').apply(list, listResult.options[0], listResult.from, listResult.to);
  assert.equal(list.state.doc.toString(), '- one\n- [ ] ', 'a list item under a list stays in it');
  assert.equal(list.state.selection.main.head, list.state.doc.length);
});

test('Return on an empty item leaves the list; on a nested one it moves out a level', () => {
  let view = viewOf('- [ ] Task\n- [ ] ');
  assert.equal(leaveEmptyItem(view), true);
  assert.equal(view.state.doc.toString(), '- [ ] Task\n\n');
  assert.equal(view.state.selection.main.head, view.state.doc.length);
  view = viewOf('- one\n  - ');
  assert.equal(leaveEmptyItem(view), true);
  assert.equal(view.state.doc.toString(), '- one\n- ');
  assert.equal(leaveEmptyItem(viewOf('- [ ] Task')), false, 'an item with text continues the list (CodeMirror)');
  assert.equal(leaveEmptyItem(viewOf('Plain')), false);
  view = viewOf('Text\n - [ ] ');
  leaveEmptyItem(view);
  assert.equal(view.state.doc.toString(), 'Text\n\n', 'one stray space is not nesting');
});
