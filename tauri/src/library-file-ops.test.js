import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardDrop, convertsToManuscript, folderDrop, manuscriptDrop, relocateWithDrafts, reorderedIds, trashPrompt } from './library-file-ops.js';

test('a manuscript row places a chapter from another folder before, after or at the end', () => {
  const folder = 'Workspaces/Exposition/Destination';
  const [first, second, third] = ['Zeta.md', 'Alpha.md', 'Beta.md'].map(name => `${folder}/${name}`);
  const incoming = 'Workspaces/Exposition/Source/Chapter 📘.md';
  const moved = `${folder}/Chapter 📘.md`;
  const shown = [first, second, third];
  assert.deepEqual(manuscriptDrop(shown, incoming, folder, second), { folder, moves: true, order: [first, moved, second, third] });
  assert.deepEqual(manuscriptDrop(shown, incoming, folder, second, true), { folder, moves: true, order: [first, second, moved, third] });
  assert.deepEqual(manuscriptDrop(shown, incoming, folder, third, true), { folder, moves: true, order: [...shown, moved] });
  assert.deepEqual(manuscriptDrop(shown, incoming, folder), { folder, moves: true, order: [...shown, moved] });
  assert.deepEqual(manuscriptDrop([], incoming, folder), { folder, moves: true, order: [moved] });
  assert.deepEqual(manuscriptDrop(shown, third, folder, first, true), { folder, moves: false, order: [first, third, second] });
  assert.equal(manuscriptDrop(shown, second, folder, second), null);
  assert.equal(manuscriptDrop(shown, 'Research/Note.md', folder, second), null);
});

test('moving an existing manuscript is distinct from converting a card for open editor updates', () => {
  const manuscript = { id: 'Workspaces/Exposition/Book/Chapter.md', manuscript: true };
  assert.equal(convertsToManuscript('Research/Chapter.md', manuscript), true);
  assert.equal(convertsToManuscript('Workspaces/Exposition/Chapter.md', manuscript), false);
  assert.equal(convertsToManuscript('Research/Chapter.md', { manuscript: false }), false);
  assert.equal(convertsToManuscript('Research/Chapter.md', undefined), false);
});

test('dropping cards on a card reorders within a folder and moves from another, as in Swift', () => {
  const list = ['Z/a.md', 'Z/b.md', 'Z/c.md', 'Z/d.md'];
  assert.deepEqual(reorderedIds(list, ['Z/d.md'], 'Z/b.md'), ['Z/a.md', 'Z/d.md', 'Z/b.md', 'Z/c.md']);
  assert.deepEqual(reorderedIds(list, ['Z/a.md', 'Z/c.md'], 'Z/d.md'), ['Z/b.md', 'Z/a.md', 'Z/c.md', 'Z/d.md']);
  assert.deepEqual(cardDrop(list, ['Z/d.md'], 'Z/a.md'), { kind: 'reorder', ids: ['Z/d.md', 'Z/a.md', 'Z/b.md', 'Z/c.md'] });
  assert.deepEqual(cardDrop(list, ['Q/x.md'], 'Z/b.md'), { kind: 'move', ids: ['Q/x.md'], folder: 'Z' });
  assert.equal(cardDrop(list, ['Z/b.md'], 'Z/b.md'), null);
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
  assert.equal(trashPrompt('Quick/Banana.md', true).message, 'Banana.md will move to the Trash. Links to this note may no longer work. The open note will close.');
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
