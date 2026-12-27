// Blocks over Markdown (new), and Swift's habit tracker and to-do formats (ported from
// Tests/TodoList/main.swift and the habit part of Tests/QuickCapture/main.swift).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addHabit, addTableColumn, addTableRow, alignTableColumn, blockAt, parseTable, removeTableColumn, removeTableRow, setTableCell, tableMarkdown, blockTemplate, deleteBlock, duplicateBlock, habitFromMarkdown, habitMarkdown, habitTypst,
  insertBlock, moveBlock, moveSelection, parseBlocks, parseHabitTable, removeHabit, renameHabit, subtreeEnd, todoFromMarkdown,
  todoMarkdown, todoPrintMarkdown, TODO_MARKER, toggleHabit, toggleTodo, turnInto,
} from './blocks.ts';

const kinds = (text: string) => parseBlocks(text).map(block => block.kind);
const slices = (text: string) => parseBlocks(text).map(block => text.slice(block.from, block.to));

test('a card splits into blocks; frontmatter and blank lines belong to none', () => {
  const card = `---
uid: 1
---
# Title

First line
second line

- one
  more of one
- [x] done
    - nested
1. first

> quote
> more

> [!tip] Callout
> body

\`\`\`typst
# not a heading

still code
\`\`\`

$$
x^2
$$

---

| a | b |
| --- | --- |
| 1 | 2 |

![Figure](Attachments/f.png)
`;
  assert.deepEqual(kinds(card), ['heading1', 'paragraph', 'bullet', 'todo', 'bullet', 'numbered', 'quote', 'callout', 'code', 'math', 'divider', 'table', 'image']);
  assert.deepEqual(slices(card).slice(1, 6), ['First line\nsecond line', '- one\n  more of one', '- [x] done', '    - nested', '1. first']);
  const blocks = parseBlocks(card);
  assert.equal(blocks[3].checked, true);
  assert.equal(blocks[4].depth, 4);
  assert.equal(blocks[8].language, 'typst');
  assert.equal(blockAt(blocks, blocks[2].from + 3), 2);
  assert.equal(blockAt(blocks, 0), -1);
  assert.equal(subtreeEnd(blocks, 3), 4, 'a list item takes its nested items along');
  assert.deepEqual(kinds('Text\n---\n'), ['paragraph'], 'a Setext heading underline stays with its text');
  assert.deepEqual(kinds(''), []);
});

test('inserting a block keeps lists tight and puts a blank line between other blocks', () => {
  const card = '# Title\n\n- one\n- two\n\nEnd\n';
  let edit = insertBlock(card, 1, 'bullet');
  assert.equal(edit.text, '# Title\n\n- one\n- \n- two\n\nEnd\n');
  assert.equal(edit.text.slice(0, edit.caret), '# Title\n\n- one\n- ');
  edit = insertBlock(card, 0, 'heading2');
  assert.equal(edit.text, '# Title\n\n## \n\n- one\n- two\n\nEnd\n');
  edit = insertBlock(card, 3, 'code');
  assert.equal(edit.text, '# Title\n\n- one\n- two\n\nEnd\n\n```\n\n```\n');
  assert.equal(edit.text.slice(edit.caret, edit.caret + 4), '\n```');
  edit = insertBlock('---\nuid: 1\n---\nBody\n', -1, 'todo');
  assert.equal(edit.text, '---\nuid: 1\n---\n- [ ] \n\nBody\n');
  assert.equal(insertBlock('', -1, 'paragraph').text, '\n');
});

test('turning a block into another kind keeps its words', () => {
  const card = 'Intro\n\nBuy milk\nand bread\n\nEnd\n';
  assert.equal(turnInto(card, 1, 'todo')!.text, 'Intro\n\n- [ ] Buy milk\n  and bread\n\nEnd\n');
  assert.equal(turnInto(card, 1, 'heading2')!.text, 'Intro\n\n## Buy milk and bread\n\nEnd\n');
  assert.equal(turnInto(card, 1, 'quote')!.text, 'Intro\n\n> Buy milk\n> and bread\n\nEnd\n');
  assert.equal(turnInto(card, 1, 'callout')!.text, 'Intro\n\n> [!note]\n> Buy milk\n> and bread\n\nEnd\n');
  assert.equal(turnInto(card, 1, 'code')!.text, 'Intro\n\n```\nBuy milk\nand bread\n```\n\nEnd\n');
  assert.equal(turnInto('## Heading\n', 0, 'paragraph')!.text, 'Heading\n');
  assert.equal(turnInto('- [x] Task\n', 0, 'numbered')!.text, '1. Task\n');
  assert.equal(turnInto('  - nested\n', 0, 'todo')!.text, '  - [ ] nested\n', 'list depth is kept between list kinds');
  assert.equal(turnInto('> [!warning] Title\n> body\n', 0, 'paragraph')!.text, 'body\n');
  assert.equal(turnInto('```js\nlet a = "```";\n```\n', 0, 'paragraph')!.text, 'let a = "```";\n');
  assert.equal(turnInto('```\n```\n', 0, 'code')!.text, '```\n```\n');
  assert.equal(turnInto('Has ``` inside\n', 0, 'code')!.text, '```\nHas ``` inside\n```\n');
  assert.equal(turnInto('| a |\n| --- |\n', 0, 'paragraph'), null, 'tables stay tables');
});

test('blocks move, duplicate and delete without disturbing the rest', () => {
  const card = '# T\n\nA\n\n- one\n  - child\n- two\n\nB\n';
  assert.deepEqual(slices(card), ['# T', 'A', '- one', '  - child', '- two', 'B']);
  assert.equal(moveBlock(card, 5, 1).text, '# T\n\nB\n\nA\n\n- one\n  - child\n- two\n');
  assert.equal(moveBlock(card, 2, 5).text, '# T\n\nA\n\n- two\n- one\n  - child\n\nB\n');
  assert.equal(moveBlock(card, 1, 6).text, '# T\n\n- one\n  - child\n- two\n\nB\n\nA\n');
  assert.equal(moveBlock(card, 2, 3).text, card, 'not into its own nested items');
  assert.equal(moveBlock(card, 1, 1).text, card);
  assert.equal(duplicateBlock(card, 2).text, '# T\n\nA\n\n- one\n  - child\n- one\n  - child\n- two\n\nB\n');
  assert.equal(deleteBlock(card, 2).text, '# T\n\nA\n\n- two\n\nB\n');
  assert.equal(deleteBlock(card, 5).text, '# T\n\nA\n\n- one\n  - child\n- two\n');
  assert.equal(deleteBlock('Only\n', 0).text, '');
});

test('to-dos tick and clear in place', () => {
  const card = 'List\n\n- [ ] one\n- [x] two\n';
  assert.equal(toggleTodo(card, 1)!.text, 'List\n\n- [x] one\n- [x] two\n');
  assert.equal(toggleTodo(card, 2)!.text, 'List\n\n- [ ] one\n- [ ] two\n');
  assert.equal(toggleTodo(card, 0), null);
});

test('Swift habit tracker: the weekly table round trips, prints as a grid, and is edited as a block', () => {
  const tracker = { title: 'Daily "writing" #1', rows: [
    { name: 'Write one card', checked: [true, false, true, false, false, false, false] },
    { name: 'Link it [twice] \\ $5 | bar', checked: Array(7).fill(false) },
  ] };
  const markdown = habitMarkdown(tracker);
  assert.equal(markdown, '# Daily "writing" #1\n\n| Habit | Mon | Tue | Wed | Thu | Fri | Sat | Sun |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n| Write one card | X |  | X |  |  |  |  |\n| Link it [twice] \\\\ $5 \\| bar |  |  |  |  |  |  |  |\n');
  assert.deepEqual(habitFromMarkdown(markdown), tracker);
  assert.deepEqual(habitFromMarkdown(markdown.replaceAll('\n', '\r\n')), tracker);
  assert.equal(habitFromMarkdown('# Notes\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n'), null, 'ordinary tables stay Markdown');
  assert.equal(habitFromMarkdown(markdown.replace('| X |', '| yes |')), null, 'only X or blank in day cells');
  const markup = habitTypst(tracker);
  assert.ok(markup.includes('kcheck(true), kcheck(false), kcheck(true)'));
  assert.ok(markup.includes('"Daily \\"writing\\" #1"') && markup.includes('"Link it [twice] \\\\ $5 | bar"'), 'names are Typst string literals');
  assert.ok(markup.includes('table.header'), 'the day header repeats on continuation cards');

  assert.deepEqual(kinds(markdown), ['heading1', 'habits']);
  let edit = toggleHabit(markdown, 1, 1, 6)!;
  assert.deepEqual(habitFromMarkdown(edit.text)!.rows[1].checked, [false, false, false, false, false, false, true]);
  edit = addHabit(edit.text, 1)!;
  assert.equal(habitFromMarkdown(edit.text)!.rows.length, 3);
  edit = renameHabit(edit.text, 1, 2, 'Read\nslowly')!;
  assert.equal(habitFromMarkdown(edit.text)!.rows[2].name, 'Read slowly');
  edit = removeHabit(edit.text, 1, 0)!;
  assert.deepEqual(habitFromMarkdown(edit.text)!.rows.map(row => row.name), ['Link it [twice] \\ $5 | bar', 'Read slowly']);
  const block = blockTemplate('habits');
  assert.deepEqual(parseHabitTable(block.markdown), [{ name: '', checked: Array(7).fill(false) }]);
  assert.equal(block.markdown.slice(block.caret - 2, block.caret), '| ', 'the caret lands in the first habit name');
});

test('Swift to-do list: round trip, completion, print output and lossless import', () => {
  const initial = { title: 'Research & errands', rows: [{ text: 'Read [book] \\ notes', done: true }, { text: 'Write **draft**', done: false }, { text: '', done: false }] };
  const saved = todoMarkdown(initial);
  const restored = todoFromMarkdown(saved)!;
  assert.equal(restored.title, initial.title, 'title round trip');
  assert.deepEqual(restored.rows.map(row => row.text), initial.rows.map(row => row.text), 'task content and escaping round trip');
  assert.deepEqual(restored.rows.map(row => row.done), [true, false, false], 'completion round trip');
  assert.equal(todoMarkdown(restored), saved, 'saved Markdown unchanged after round trip');
  assert.ok(!todoPrintMarkdown(initial).includes(TODO_MARKER), 'marker omitted from printed output');
  assert.ok(todoPrintMarkdown(initial).includes('- [x] Read'), 'printed output contains completed task');
  assert.equal(todoFromMarkdown('# unrelated\n- [ ] task\n'), null, 'arbitrary Markdown not converted');
  assert.equal(todoFromMarkdown(saved + 'Extra paragraph\n'), null, 'extra content not dropped');
  assert.equal(todoFromMarkdown(saved.replace(TODO_MARKER, '<!-- other -->')), null, 'different marker not converted');
  assert.equal(todoFromMarkdown(saved.replaceAll('\n', '\r\n'))?.rows.length, 3, 'CRLF line endings');
  assert.deepEqual(todoFromMarkdown(todoMarkdown({ title: 'Empty', rows: [] }))?.rows, [], 'empty list');
  assert.deepEqual(kinds(saved), ['paragraph', 'heading1', 'todo', 'todo', 'todo'], 'a Swift to-do file is a heading and to-do blocks');
});

test('tables: cells read and written as GitHub Markdown, rows and columns added and removed', () => {
  const card = 'Intro\n\n| Name | Note |\n|:--|--:|\n| a \\| b | `x \\| y` |\n| short |\n\nEnd\n';
  assert.deepEqual(kinds(card), ['paragraph', 'table', 'paragraph']);
  const table = parseTable(slices(card)[1])!;
  assert.deepEqual(table, { header: ['Name', 'Note'], align: ['left', 'right'], rows: [['a \\| b', '`x \\| y`'], ['short', '']] },
    'escaped bars stay in their cell (in code too, as GitHub reads them); short rows are filled');
  assert.equal(tableMarkdown(table), '| Name   | Note     |\n| :----- | -------: |\n| a \\| b | `x \\| y` |\n| short  |          |');
  assert.deepEqual(parseTable(tableMarkdown(table)), table, 'round trip');
  assert.equal(parseTable('| a | b |\n| - |'), null, 'the delimiter row must match the header');

  let edit = setTableCell(card, 1, 1, 1, 'two\nlines | bar')!;
  assert.deepEqual(parseTable(slices(edit.text)[1])!.rows[1], ['short', 'two\nlines \\| bar']);
  assert.ok(edit.text.startsWith('Intro\n\n|') && edit.text.endsWith('|\n\nEnd\n'), 'only the table changes');
  edit = setTableCell(edit.text, 1, -1, 0, 'Who')!;
  assert.equal(parseTable(slices(edit.text)[1])!.header[0], 'Who');
  edit = addTableRow(edit.text, 1, 0)!;
  assert.deepEqual(parseTable(slices(edit.text)[1])!.rows[0], ['', '']);
  edit = addTableColumn(edit.text, 1, 1)!;
  let after = parseTable(slices(edit.text)[1])!;
  assert.deepEqual(after.header, ['Who', '', 'Note']);
  assert.deepEqual(after.align, ['left', null, 'right']);
  edit = alignTableColumn(edit.text, 1, 1, 'center')!;
  assert.match(edit.text, /\| :-+: \|/);
  edit = removeTableColumn(edit.text, 1, 0)!;
  edit = removeTableRow(edit.text, 1, 0)!;
  after = parseTable(slices(edit.text)[1])!;
  assert.deepEqual(after.header, ['', 'Note']);
  assert.equal(after.rows.length, 2);
  edit = removeTableColumn(removeTableColumn(edit.text, 1, 0)!.text, 1, 0)!;
  assert.equal(edit.text, 'Intro\n\nEnd\n', 'removing the last column removes the table');
  assert.equal(setTableCell(card, 0, 0, 0, 'x'), null);
});

test('callouts print with their title in bold instead of the [!type] marker', async () => {
  const { printedCalloutLine, calloutTitle } = await import('./blocks.ts');
  const { prepare } = await import('./typeset.ts');
  assert.equal(printedCalloutLine('> [!tip]'), '> **Tip**');
  assert.equal(printedCalloutLine('> [!warning]- Mind *this*'), '> **Mind \\*this\\***');
  assert.equal(printedCalloutLine('> plain quote'), null);
  assert.equal(calloutTitle('custom-kind'), 'Custom-kind');
  const [markdown] = prepare('# Card\n\n> [!note] Remember\n> the body\n\n```\n> [!note] stays in code\n```\n', 'Card.md', false);
  assert.ok(markdown.includes('> **Remember**\n> the body'));
  assert.ok(markdown.includes('> [!note] stays in code'), 'code is left as typed');
});

test('toggles are foldable callouts: made from "/", turned into, folded in the file', async () => {
  const { parseBlocks, blockTemplate, turnInto, calloutFold, setCalloutFold, printedCalloutLine } = await import('./blocks.ts');
  const text = '# Card\n\n> [!toggle]- Details\n> hidden line\n\nAfter\n';
  const blocks = parseBlocks(text);
  assert.deepEqual(blocks.map(block => block.kind), ['heading1', 'toggle', 'paragraph']);
  assert.equal(calloutFold(text, blocks[1].from), 'folded');
  const opened = setCalloutFold(text, blocks[1].from, false)!;
  assert.equal(opened.text, '# Card\n\n> [!toggle]+ Details\n> hidden line\n\nAfter\n');
  assert.equal(calloutFold(opened.text, blocks[1].from), 'open');
  assert.equal(setCalloutFold('> [!note] Plain\n> x', 0, true)!.text, '> [!note]- Plain\n> x', 'any callout can fold');
  assert.equal(calloutFold('> [!note] Plain', 0), null);
  assert.equal(blockTemplate('toggle').markdown, '> [!toggle]+ ');
  const turned = turnInto('Title line\nmore', 0, 'toggle')!;
  assert.equal(turned.text, '> [!toggle]+ Title line\n> more');
  assert.equal(turnInto(turned.text, 0, 'paragraph')!.text, 'Title line\nmore', 'the title is kept when it turns back');
  assert.equal(printedCalloutLine('> [!toggle]- Details'), '> **Details**');
});

test('table lists, escaped bars and explicit line breaks survive edits without padding every row to the longest note', () => {
  const body = '- [[One\\|A]]\n- [ ] Two\n\n3. Three';
  const grid = { header: ['Notes'], align: [null], rows: [[body], ['x'.repeat(8000)], ['last']] };
  const markdown = tableMarkdown(grid);
  assert.equal(markdown.split('\n').length, 5);
  assert.ok(markdown.length < 8500);
  assert.deepEqual(parseTable(markdown), grid);
  assert.deepEqual(parseTable('| Title |\n| --- |\n| One<br />Two<br/>Three\\<br> |')?.rows, [['One\nTwo\nThree\\<br>']]);
  assert.equal(parseTable('| Name |\n| --- |\n| one | surplus |'), null);
});

test('⌥↑ and ⌥↓ move whole passages, keep the selection, and stop at the title and the notes', () => {
  const text = '# T\n\nA one\nA two\n\n> B[^1]\n\nC\n\n- x\n- y\n\n[^1]: Note\n';
  const at = (piece: string) => text.indexOf(piece);
  const up = moveSelection(text, at('B['), at('B['), true)!;
  assert.equal(up.text, '# T\n\n> B[^1]\n\nA one\nA two\n\nC\n\n- x\n- y\n\n[^1]: Note\n');
  assert.equal(up.text.slice(up.anchor, up.anchor + 2), 'B[');
  assert.equal(moveSelection(up.text, up.anchor, up.head, false)!.text, text, 'and back');
  assert.equal(moveSelection(up.text, up.anchor, up.head, true)!.text, up.text, 'not above the title');
  const both = moveSelection(text, at('two'), at('B['), false)!;
  assert.equal(both.text, '# T\n\nC\n\nA one\nA two\n\n> B[^1]\n\n- x\n- y\n\n[^1]: Note\n');
  assert.equal(both.text.slice(both.anchor, both.head), 'two\n\n> ');
  const last = moveSelection(text, at('C\n'), at('C\n'), false)!;
  assert.equal(last.text, '# T\n\nA one\nA two\n\n> B[^1]\n\n- x\n- y\n\nC\n\n[^1]: Note\n', 'past a list whole, above the notes');
  assert.equal(moveSelection(last.text, last.anchor, last.head, false)!.text, last.text);
  assert.equal(moveSelection(text, at('Note'), at('Note'), true), null);
  assert.equal(moveSelection('P\n> Q\n\nR', 8, 8, true)!.text, 'P\n\nR\n\n> Q', 'blocks that touched do not run together');
  assert.equal(moveBlock(text, 1, 99).text, '# T\n\n> B[^1]\n\nC\n\n- x\n- y\n\nA one\nA two\n\n[^1]: Note\n', 'the end is above the notes');
});

test('⌥↑ and ⌥↓ in a list move the item with what is under it, and the numbers stay in order', () => {
  // | is the caret, in and out.
  const move = (marked: string, up: boolean) => {
    const at = marked.indexOf('|'), text = marked.replace('|', '');
    const moved = moveSelection(text, at, at, up);
    return moved && moved.text.slice(0, moved.head) + '|' + moved.text.slice(moved.head);
  };
  assert.equal(move('1. a\n2. b|b\n3. c\n', true), '1. b|b\n2. a\n3. c\n');
  assert.equal(move('1. a\n2. b|b\n3. c\n', false), '1. a\n2. c\n3. b|b\n');
  assert.equal(move('4. a\n5. b|\n6. c\n', true), '4. b|\n5. a\n6. c\n', 'a list that starts at 4 still does');
  assert.equal(move('1. a\n   - x\n2. b|\n', true), '1. b|\n2. a\n   - x\n', 'past the whole item above');
  assert.equal(move('1. a|\n   1. x\n   2. y\n2. b\n', false), '1. b\n2. a|\n   1. x\n   2. y\n', 'with its own list, numbered as it was');
  assert.equal(move('- a\n- b|\n', true), '- b|\n- a\n');
  assert.equal(move('- a\n- b\n  - c|\n', true), '- a\n  - c|\n- b\n', 'a nested item joins the item above its own');
  assert.equal(move('- b\n  - c|\n', true), '- b\n  - c|\n', 'nothing above to be nested in');
  assert.equal(move('1. a\n1. b|\n1. c\n', true), '1. b|\n1. a\n1. c\n', 'a list written all in ones is left so');
  assert.equal(move('9. a\n10. b|\n    - x\n', true), '9. b|\n    - x\n10. a\n');
  assert.equal(move('9. a|\n   - x\n10. b\n', false), '9. b\n10. a|\n    - x\n', 'a longer number takes its nested lines along');
  assert.equal(move('C\nD\n\n1. a|\n2. b\n', true), '1. a|\n\nC\nD\n\n1. b\n', 'out of the list, past the passage: what stays starts again');
  assert.equal(move('1. a|\n\nC\n\n1. b\n', false), 'C\n\n1. a|\n2. b\n', 'and back in');
  assert.equal(move('1. a\n2. b|\n\nC\n\nD\n', false), '1. a\n\nC\n\n1. b|\n\nD\n');
  assert.equal(move('# T\n1. a|\n2. b\n', true), '# T\n1. a|\n2. b\n', 'not above the title');
  assert.equal(move('1. a\n2. b|\n\n[^1]: Note\n', false), '1. a\n2. b|\n\n[^1]: Note\n', 'nor below the notes');
  const both = moveSelection('1. a\n2. b\n3. c\n4. d\n', 8, 13, false)!;
  assert.equal(both.text, '1. a\n2. d\n3. b\n4. c\n', 'all that are selected');
});
test('dragging an item, or Move Up in its menu, keeps the numbers in order', () => {
  assert.equal(moveBlock('1. a\n2. b\n3. c\n', 2, 0).text, '1. c\n2. a\n3. b\n');
  const edit = moveBlock('1. a\n2. b\n\nP\n', 0, 3);
  assert.match(edit.text, /^1\. b\n/);
});
test('a chunk that becomes a card takes its words along and leaves its place in the note', async () => {
  const { cardChunk } = await import('./blocks.ts');
  const take = (text: string, index: number, anchor = -1, head = -1) => {
    const chunk = cardChunk(text, index, anchor, head);
    return chunk && [chunk.words, chunk.quoted, text.slice(0, chunk.from) + '[[X]]' + text.slice(chunk.to)];
  };
  assert.deepEqual(take('# T\n\nOne\ntwo\n\nEnd\n', 1), ['One\ntwo', false, '# T\n\n[[X]]\n\nEnd\n']);
  assert.deepEqual(take('> Said[^1]\n\nEnd\n', 0), ['> Said[^1]', true, '[[X]]\n\nEnd\n']);
  assert.deepEqual(take('1. a\n2. b\n   more\n   - x\n3. c\n', 1), ['b\nmore\n- x', false, '1. a\n2. [[X]]\n3. c\n'], 'a list item keeps its number in the note');
  assert.deepEqual(take('- [x] do\n- y\n', 0), ['do', false, '- [x] [[X]]\n- y\n']);
  assert.deepEqual(take('# T\n\n## A\n\nP\n\n### B\n\nQ\n\n## C\n', 1), ['## A\n\nP\n\n### B\n\nQ', false, '# T\n\n[[X]]\n\n## C\n'], 'a heading takes its section');
  const two = 'One\n\nTwo\n\nThree\n';
  assert.deepEqual(take(two, 1, 1, 7), ['One\n\nTwo', false, '[[X]]\n\nThree\n'], 'all that is selected');
  assert.deepEqual(take(two, 2, 1, 7), ['Three', false, 'One\n\nTwo\n\n[[X]]\n'], 'unless the handle is on another');
  assert.equal(take('# T\n\nOne\n', 0), null, 'the title is the card itself');
  assert.equal(take('One\n\n[^1]: Note\n', 1), null, 'nor a footnote');
});
