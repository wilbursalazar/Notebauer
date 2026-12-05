import assert from 'node:assert/strict';
import test from 'node:test';
import { activeManuscriptSection, attachResearch, manuscriptSections, moveSectionResearch, planSectionMove, sectionPiles, siblingSectionMoves } from './src/exposition.ts';

test('preserves Swift heading keys and ignores metadata and code', () => {
  const sections = manuscriptSections('\uFEFF---\r\n# Hidden\r\n---\r\nIntro\r\n# Draft\r\n  ## [[Source|Evidence]][^1] ##\r\n~~~md\r\n# Sample\r\n~~~\r\n## Evidence (2)\r\n## Evidence\r\n');
  assert.deepEqual(sections.map(section => [section.key, section.level, section.line]), [
    ['Draft', 1, 5], ['Evidence', 2, 6], ['Evidence (2)', 2, 10], ['Evidence (3)', 2, 11],
  ]);
  assert.equal(activeManuscriptSection(sections, 4), undefined);
  assert.equal(activeManuscriptSection(sections, 9).key, 'Evidence');
});

test('research follows repeated headings when their bodies move', () => {
  const original = manuscriptSections('## Research\nA first observation.\n## Research\nA second observation.\n');
  const manuscript = { id: 'Workspaces/Exposition/Draft.md', title: 'Draft' };
  const note = { id: 'Field Note.md', title: 'Field Note', text: '---\nuid: reference\n---\n# Field Note' };
  const initial = attachResearch([], manuscript, original, original[0], note);
  const both = attachResearch(initial, manuscript, original, original[1], { id: 'Second.md', title: 'Second' });
  const moved = manuscriptSections('## Research\nA second observation.\n## Research\nA first observation.\n');
  assert.equal(sectionPiles(moved, both[0].piles).get('Research (2)').id, both[0].pins[0].pileID);
  assert.equal(attachResearch(both, manuscript, moved, moved[1], { ...note, id: 'Renamed.md' }), both);
  const updated = attachResearch(both, manuscript, moved, moved[1], { id: 'Extra.md', title: 'Extra' });
  assert.equal(updated[0].pins[2].pileID, both[0].pins[0].pileID);
  assert.equal(both[0].piles[0].title, 'Research');
  assert.equal(updated[0].piles[0].title, 'Research (2)');
});

test('moving a section keeps its child headings and manuscript frontmatter', () => {
  const prefix = '---\ntitle: Book\n---\nIntroduction\n';
  const text = `${prefix}# One\nText A\n## Evidence\nFirst\n# Two\nText B\n## Evidence\nSecond\n`;
  const moved = planSectionMove(text, 'One', null);
  assert.equal(moved.text, `${prefix}# Two\nText B\n## Evidence\nSecond\n# One\nText A\n## Evidence\nFirst\n`);
  assert.equal(moved.mapped.get('Evidence').key, 'Evidence (2)');
  assert.equal(moved.mapped.get('Evidence (2)').key, 'Evidence');
  assert.equal(planSectionMove(text, 'One', 'Evidence'), null);
  assert.equal(planSectionMove(text, 'One', 'Two'), null);
  assert.equal(planSectionMove(text, 'Two', 'Missing'), null);
  assert.deepEqual(siblingSectionMoves(moved.original, 0), { earlier: undefined, later: null });
  assert.deepEqual(siblingSectionMoves(moved.original, 1), { earlier: undefined, later: undefined });
  assert.deepEqual(siblingSectionMoves(moved.original, 2), { earlier: 'One', later: undefined });
  assert.equal(planSectionMove('# One\n# Two\n```\n', 'Two', 'One'), null);
});

test('renames legacy stack keys after reordering identical headings without losing research', () => {
  const original = '# Book\n## Evidence\n## Evidence\n';
  const plan = planSectionMove(original, 'Evidence (2)', 'Evidence');
  assert.equal(plan.text, original);
  const manuscript = { id: 'Workspaces/Exposition/Book.md', title: 'Book' };
  const withFirst = attachResearch([], manuscript, plan.original, plan.original[1], { id: 'First.md', title: 'First' });
  const saved = attachResearch(withFirst, manuscript, plan.original, plan.original[2], { id: 'Second.md', title: 'Second' });
  const unrelated = { id: 'unrelated', name: 'Other research' };
  const boards = moveSectionResearch([unrelated, ...saved], manuscript.id, plan);
  assert.equal(boards[0], unrelated);
  assert.deepEqual(boards[1].piles.map(pile => [pile.title, pile.id]), [
    ['Evidence', saved[0].piles[1].id], ['Evidence (2)', saved[0].piles[0].id],
  ]);
  assert.deepEqual(boards[1].pins, saved[0].pins);
});
