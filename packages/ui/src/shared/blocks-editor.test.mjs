// The block layer's editor rules (shared/blocks-editor.mjs), run on CodeMirror state without a page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CompletionContext } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { BLOCK_CHOICES, caretAfterCheckbox, leaveEmptyItem, matchBlockChoices, removeTodoMarker, slashCompletion } from './blocks-editor.mjs';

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
  assert.deepEqual(at('Some text /quo').options.map(option => option.label), ['Quote'], 'after a space mid-line, too');
  assert.equal(at('and/or'), null, 'a slash inside a word is prose');
  assert.equal(at('1/2'), null);
  assert.deepEqual(at('/heading 2').options.map(option => option.label), ['Heading 2'], 'a query may hold spaces');
  assert.deepEqual(at('/head').options.map(option => option.label), ['Heading 1', 'Heading 2', 'Heading 3']);
  assert.deepEqual(at('/to-do').options.map(option => option.label), ['To-do']);
  assert.deepEqual(at('/h2').options.map(option => option.label), ['Heading 2']);
  assert.equal(at('/table of contents'), null, 'with a space and no match, the menu steps aside');
  assert.equal(at('Intro\n\n/').options[0].section.name, 'Basic', 'grouped when nothing is typed');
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

test('Text under a paragraph is a paragraph of its own; mid-line, a block goes on the next line', () => {
  let view = viewOf('Intro\n/');
  let result = slashCompletion(new CompletionContext(view.state, view.state.doc.length, false));
  result.options.find(option => option.label === 'Text').apply(view, result.options[0], result.from, result.to);
  assert.equal(view.state.doc.toString(), 'Intro\n\n');
  view = viewOf('Some words /quo\nNext');
  result = slashCompletion(new CompletionContext(view.state, 15, false));
  result.options[0].apply(view, result.options[0], result.from, result.to);
  assert.equal(view.state.doc.toString(), 'Some words\n\n> \n\nNext', 'set apart from the line after, too');
  assert.equal(view.state.selection.main.head, 'Some words\n\n> '.length);
  assert.deepEqual(matchBlockChoices('zzz'), []);
  view = viewOf('Above\n/');
  result = slashCompletion(new CompletionContext(view.state, view.state.doc.length, false));
  result.options.find(option => option.label === 'Divider').apply(view, result.options[0], result.from, result.to);
  assert.equal(view.state.doc.toString(), 'Above\n\n---\n');
  assert.equal(view.state.selection.main.head, view.state.doc.length, 'the caret waits below the rule');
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
  view = viewOf('> quoted\n> ');
  assert.equal(leaveEmptyItem(view), true);
  assert.equal(view.state.doc.toString(), '> quoted\n\n', 'Return on an empty quote line leaves the quote');
  assert.equal(leaveEmptyItem(viewOf('> ')), false, 'a lone > is the start of a quote');
  view = viewOf('Text\n - [ ] ');
  leaveEmptyItem(view);
  assert.equal(view.state.doc.toString(), 'Text\n\n', 'one stray space is not nesting');
});

test('table links preserve aliases, inline code and adjacent destinations', async () => {
  const { tableLinks } = await import('./blocks-editor.mjs');
  const url = 'notebauer://card/abc?path=A.md&vault=My%20Notes';
  const text = '[[A\\|Alias]] [site](https://example.org/a(b)) ' + url + ' \x60[[ignored]]\x60 ![[image]]';
  assert.deepEqual(tableLinks(text).map(({ target, label, wiki }) => [target, label, wiki]), [
    ['A', 'Alias', true], ['https://example.org/a(b)', 'site', false], [url, url, false],
  ]);
});

test('Enter continues a cell list, resets checks, and ends empty items', async () => {
  const { cellContinuation } = await import('./blocks-editor.mjs');
  assert.equal(cellContinuation('- first'), '- ');
  assert.equal(cellContinuation('10. ten'), '11. ');
  assert.equal(cellContinuation('* [x] done'), '* [ ] ');
  assert.equal(cellContinuation('2) '), '');
  assert.equal(cellContinuation('plain'), null);
});

test('/citation opens New Source and removes only the command', () => {
  const view = viewOf('Before /citation after', 16);
  const context = new CompletionContext(view.state, 16, false);
  assert.equal(slashCompletion(context).options[0].label, 'Quote');
  let opened = 0;
  const result = slashCompletion(context, () => opened++);
  const [option] = result.options;
  assert.equal(option.label, 'Citation');
  option.apply(view, option, result.from, result.to);
  assert.equal(opened, 1);
  assert.equal(view.state.doc.toString(), 'Before  after');
});

test('a to-do keeps its checkbox: the caret never rests before it, and Backspace after it makes the line text', () => {
  const doc = 'Intro\n- [ ] Buy milk\n  - [x] Nested';
  let state = EditorState.create({ doc, extensions: [caretAfterCheckbox] });
  const start = doc.indexOf('- [ ]'), text = doc.indexOf('Buy');
  state = state.update({ selection: { anchor: start } }).state;
  assert.equal(state.selection.main.head, text, 'Home or a click before the box lands at the start of the text');
  state = state.update({ selection: { anchor: start } }).state;
  assert.equal(state.selection.main.head, 'Intro'.length, 'moving left from the text goes on to the line above');
  state = state.update({ selection: { anchor: doc.indexOf('Nested') - 4 } }).state;
  assert.equal(state.selection.main.head, doc.indexOf('Nested'), 'nested to-dos too');
  state = state.update({ selection: { anchor: doc.indexOf('milk') } }).state;
  assert.equal(state.selection.main.head, doc.indexOf('milk'), 'the rest of the line is left alone');

  const code = 'Intro\n```\n- [ ] not a to-do\n```\n';
  let fenced = EditorState.create({ doc: code, extensions: [caretAfterCheckbox] });
  fenced = fenced.update({ selection: { anchor: code.indexOf('- [ ]') } }).state;
  assert.equal(fenced.selection.main.head, code.indexOf('- [ ]'), 'inside a code block the caret goes where it is put');
  const fencedView = viewOf(code, code.indexOf('not'));
  assert.equal(removeTodoMarker(fencedView), false, 'and Backspace there is ordinary');

  const view = viewOf(doc, text);
  assert.equal(removeTodoMarker(view), true);
  assert.equal(view.state.doc.toString(), 'Intro\nBuy milk\n  - [x] Nested');
  assert.equal(view.state.selection.main.head, 'Intro\n'.length);
  const nested = viewOf(doc, doc.indexOf('Nested'));
  assert.equal(removeTodoMarker(nested), true);
  assert.equal(nested.state.doc.toString(), 'Intro\n- [ ] Buy milk\n  Nested', 'a nested one keeps its indent');
  assert.equal(removeTodoMarker(viewOf(doc, doc.indexOf('milk'))), false, 'elsewhere Backspace deletes as usual');
  assert.equal(removeTodoMarker(viewOf('- plain item', 2)), false, 'only to-dos');
});
