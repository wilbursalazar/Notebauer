import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardDrop, folderDrop, relocateWithDrafts, reorderedIds, trashPrompt } from './library-file-ops.js';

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

test('Finder drops link like Swift: attachments relative to the card, notes by name', async () => {
  const { attachmentLink, dropLinks } = await import('./library-file-ops.js');
  assert.equal(attachmentLink('Attachments/My report.pdf', 'Quick/Idea.md'), '[My report.pdf](../Attachments/My%20report.pdf)');
  assert.equal(attachmentLink('Attachments/a].png', 'Note.md'), '[a\\].png](Attachments/a%5D.png)');
  assert.equal(attachmentLink('Attachments/x.pdf', 'Attachments/Deep/c.md'), '[x.pdf](../x.pdf)');
  assert.deepEqual(dropLinks({ imported: [{ kind: 'note', to: 'Quick/Idea 2.md' }, { kind: 'attachment', to: 'Attachments/p.pdf' }, { kind: 'folder', to: 'Quick/F' }],
    inside: ['Zettel/21 Memory.md', 'Attachments/old.pdf'] }, 'Quick/Card.md'),
  ['[old.pdf](../Attachments/old.pdf)', '[p.pdf](../Attachments/p.pdf)', '[[Idea 2]]', '[[21 Memory]]']);
});
