import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardDrop, folderDrop, manuscriptDrop, manuscriptParentShortcut, readCardDrag, readResearchDrag, relocateWithDrafts,
  reorderedIds, researchDragEffect, trashPrompt, writeCardDrag, writeStackDrag , folderLabel, relocationSummary } from './library-file-ops.js';

test('dragging a library stack copies its cards in order and cannot relocate them', () => {
  const data = new Map();
  const transfer = { get types() { return [...data.keys()]; }, setData: (type, value) => data.set(type, value),
    getData: type => data.get(type) ?? '' };
  const ids = ['Sources/Second.md', 'Sources/First.md'];
  writeStackDrag(transfer, ids);
  assert.equal(researchDragEffect(transfer, true), 'copy');
  assert.deepEqual(readResearchDrag(transfer).ids, ids);
  assert.deepEqual(readCardDrag(transfer).ids, []);
});

test('a Research drag identifies its exposition even when another exposition has the same section title', () => {
  const data = new Map();
  const transfer = { get types() { return [...data.keys()]; }, setData: (type, value) => data.set(type, value),
    getData: type => data.get(type) ?? '' };
  const id = 'Research/Source.md';
  const manuscript = 'Manuscripts/Book.md';
  writeCardDrag(transfer, [id], [{ id }], 'Evidence', manuscript);
  assert.deepEqual(readResearchDrag(transfer), { ids: [id], section: 'Evidence', folder: null, manuscript });
});

test('the Exposition parent shortcut is scoped to nested folders and the primary modifier', () => {
  const root = 'Manuscripts';
  const folder = root + '/Draft/Act One';
  const commandUp = { key: 'ArrowUp', metaKey: true };
  const controlUp = { key: 'ArrowUp', ctrlKey: true };
  assert.equal(manuscriptParentShortcut(commandUp, folder, root, true), root + '/Draft');
  assert.equal(manuscriptParentShortcut(controlUp, root + '/Draft', root, false), root);
  assert.equal(manuscriptParentShortcut(commandUp, root, root, true), null);
  assert.equal(manuscriptParentShortcut(commandUp, null, root, true), null);
  assert.equal(manuscriptParentShortcut(commandUp, 'Expositions Copy/Draft', root, true), null);
  assert.equal(manuscriptParentShortcut(controlUp, folder, root, true), null);
  assert.equal(manuscriptParentShortcut(commandUp, folder, root, false), null);
  for (const option of ['altKey', 'shiftKey', 'ctrlKey', 'repeat', 'defaultPrevented']) {
    assert.equal(manuscriptParentShortcut({ ...commandUp, [option]: true }, folder, root, true), null, option);
  }
});

test('dropping cards on a card reorders within a folder and moves from another, as in Swift', () => {
  const list = ['Z/a.md', 'Z/b.md', 'Z/c.md', 'Z/d.md'];
  assert.deepEqual(reorderedIds(list, ['Z/d.md'], 'Z/b.md'), ['Z/a.md', 'Z/d.md', 'Z/b.md', 'Z/c.md']);
  assert.deepEqual(reorderedIds(list, ['Z/a.md', 'Z/c.md'], 'Z/d.md'), ['Z/b.md', 'Z/a.md', 'Z/c.md', 'Z/d.md']);
  assert.deepEqual(cardDrop(list, ['Z/d.md'], 'Z/a.md'), { kind: 'reorder', ids: ['Z/d.md', 'Z/a.md', 'Z/b.md', 'Z/c.md'] });
  assert.deepEqual(cardDrop(list, ['Q/x.md'], 'Z/b.md'), { kind: 'move', ids: ['Q/x.md'], folder: 'Z' });
  assert.equal(cardDrop(list, ['Z/b.md'], 'Z/b.md'), null);
});

test('dropping expositions between rows retains the position for both moved and existing chapters', () => {
  const folder = 'Manuscripts/Destination';
  const [first, second, third] = ['Opening.md', 'Middle.md', 'Final.md'].map(name => folder + '/' + name);
  const chapters = [first, second, third];
  const elsewhere = 'Manuscripts/Source/New chapter.md';
  assert.deepEqual(manuscriptDrop(chapters, [elsewhere], second, false), {
    folder, moved: [elsewhere], order: [first, elsewhere, second, third],
  });
  assert.deepEqual(manuscriptDrop(chapters, [elsewhere, second], first, true), {
    folder, moved: [elsewhere], order: [first, elsewhere, second, third],
  });
  assert.deepEqual(manuscriptDrop(chapters, [first], third, true), {
    folder, moved: [], order: [second, third, first],
  });
  assert.equal(manuscriptDrop(chapters, [first], first, false), null);
  assert.equal(manuscriptDrop(chapters, [first], elsewhere, false), null);
  assert.deepEqual(manuscriptDrop(chapters, [elsewhere], null, false, folder), {
    folder, moved: [elsewhere], order: [...chapters, elsewhere],
  });
  assert.deepEqual(manuscriptDrop([], [elsewhere], null, false, folder), {
    folder, moved: [elsewhere], order: [elsewhere],
  });
});

test('dropping on a folder moves cards or folders, never a folder into itself', () => {
  assert.deepEqual(folderDrop({ cards: ['Q/x.md', 'Z/y.md'] }, 'Z'), { kind: 'move', ids: ['Q/x.md'], folder: 'Z' });
  assert.equal(folderDrop({ cards: ['Z/y.md'] }, 'Z'), null);
  assert.deepEqual(folderDrop({ folder: 'Topics/Logic' }, 'Archive'), { kind: 'moveFolder', path: 'Topics/Logic', into: 'Archive' });
  assert.equal(folderDrop({ folder: 'Topics' }, 'Topics/Logic'), null);
  assert.equal(folderDrop({ folder: 'Topics' }, 'Topics'), null);
  assert.equal(folderDrop({ folder: 'Topics/Logic' }, 'Topics'), null);
});

test('Trash asks with Swift\'s wording', () => {
  assert.equal(trashPrompt('Quick/Banana.md', true).message, 'Banana.md will move to the Trash. Links to this card may no longer work. The open card will close.');
  assert.equal(trashPrompt('Banana.md', false).confirm, 'Move to Trash');
});

test('relocation saves the affected drafts first, then passes their saved texts', async () => {
  const calls = [];
  const invoke = async (command, args) => {
    calls.push(args);
    return args.dryRun ? { affected: ['Quick/Old.md', 'Ref.md'] } : { moved: [{ from: 'Quick/Old.md', to: 'Quick/New.md' }] };
  };
  const saved = [];
  const result = await relocateWithDrafts({
    invoke, request: { kind: 'renameCard', id: 'Quick/Old.md', title: 'New' },
    saveDrafts: async ids => { saved.push(...ids); return true; },
    savedTexts: ids => Object.fromEntries(ids.map(id => [id, `saved ${id}`])),
  });
  assert.deepEqual(saved, ['Quick/Old.md', 'Ref.md']);
  assert.deepEqual(calls[1].expected, { 'Quick/Old.md': 'saved Quick/Old.md', 'Ref.md': 'saved Ref.md' });
  assert.deepEqual(calls[1].preparedIds, ['Quick/Old.md', 'Ref.md']);
  assert.equal(result.moved[0].to, 'Quick/New.md');
  const stopped = await relocateWithDrafts({ invoke, request: {}, saveDrafts: async () => false, savedTexts: () => ({}) });
  assert.equal(stopped, null);
});

test('Finder drops link like Swift: attachments relative to the card, notes by name', async () => {
  const { attachmentLink, dropLinks } = await import('./library-file-ops.js');
  assert.equal(attachmentLink('Attachments/My report.pdf', 'Quick/Idea.md'), '[My report.pdf](../Attachments/My%20report.pdf)');
  assert.equal(attachmentLink('Attachments/a].png', 'Note.md'), '![a\\].png](Attachments/a%5D.png)');
  assert.equal(attachmentLink('Attachments/x.pdf', 'Attachments/Deep/c.md'), '[x.pdf](../x.pdf)');
  assert.deepEqual(dropLinks({ imported: [{ kind: 'note', to: 'Quick/Idea 2.md' }, { kind: 'attachment', to: 'Attachments/p.pdf' }, { kind: 'folder', to: 'Quick/F' }],
    inside: ['Zettel/21 Memory.md', 'Attachments/old.pdf'] }, 'Quick/Card.md'),
  ['[old.pdf](../Attachments/old.pdf)', '[p.pdf](../Attachments/p.pdf)', '[[Idea 2]]', '[[21 Memory]]']);
});

test('a move names where the files went and how to put them back', () => {
  const one = relocationSummary({ kind: 'moveCards', ids: ['Zettel/A.md'], folder: 'Research/Rome' },
    { moved: [{ from: 'Zettel/A.md', to: 'Research/Rome/A.md' }], folder: null });
  assert.equal(one.message, 'Moved “A” to Research › Rome.');
  assert.deepEqual(one.undo, [{ kind: 'moveCards', ids: ['Research/Rome/A.md'], folder: 'Zettel' }]);
  const two = relocationSummary({ kind: 'moveCards' }, { moved: [
    { from: 'Zettel/A.md', to: 'B.md' }, { from: 'Quick/B.md', to: 'B 2.md' }], folder: null });
  assert.equal(two.message, 'Moved 2 cards to the top of the vault.');
  assert.equal(two.undo, null, 'a file renamed to avoid a clash cannot be put back exactly');
  const folder = relocationSummary({ kind: 'moveFolder' }, { moved: [], folder: { from: 'Rome', to: 'Research/Rome' }, boardsWarning: 'Boards not saved.' });
  assert.equal(folder.message, 'Moved the folder Rome into Research. Boards not saved.');
  assert.deepEqual(folder.undo, { kind: 'moveFolder', path: 'Research/Rome', into: '' });
  const renamed = relocationSummary({ kind: 'renameFolder' }, { moved: [], folder: { from: 'Research/Rome', to: 'Research/Roma' } });
  assert.deepEqual(renamed, { message: 'Renamed the folder Rome to Roma.', undo: { kind: 'renameFolder', path: 'Research/Roma', name: 'Rome' } });
  assert.equal(relocationSummary({ kind: 'followTitle' }, { moved: [{ from: 'a.md', to: 'b.md' }] }), null);
  assert.equal(folderLabel(''), 'the top of the vault');
});
