import assert from 'node:assert/strict';
import test from 'node:test';
import { activeManuscriptSection, attachResearch, manuscriptSections, sectionPiles } from './src/exposition.ts';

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
