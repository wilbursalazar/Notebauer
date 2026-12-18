import test from 'node:test';
import assert from 'node:assert/strict';
import { deskOverview, deskThemes } from './researchers-workshop.js';
import { proseWords, readNote } from './desk.js';

const confessions = { id: 'Bibliography/Augustine — Confessions.md', raw: '# Augustine — Confessions\n\nSource: Augustine, *Confessions*, trans. Henry Chadwick (Oxford: Oxford University Press, 1991).\n' };
const city = { id: 'Bibliography/Augustine — City of God.md', raw: '# Augustine — City of God\n\nSource: Augustine, *City of God* (London: Penguin, 2003).\n' };
const rest = { id: 'Research/Restless.md', raw: '# Restless heart\n\nYou have made us for yourself, and our heart is restless until it rests in you.\n\nSource: Augustine, *Confessions*, 3.\n\n#desire #rest' };
const memory = { id: 'Research/Memory.md', raw: '# Memory palace\n\nGreat is the power of memory, a fearful thing, O my God, a deep and boundless manifoldness.\n\nSource: Augustine, *Confessions*, 185.\n\n#memory #desire' };
const twoCities = { id: 'Research/Two cities.md', raw: '# Two loves\n\nTwo loves have made two cities.\n\nSource: Augustine, *City of God*, 632.\n\n#desire' };
const mine = { id: 'Zettel/Mine.md', raw: '# My hunch\n\nDesire orders memory. #desire' };

test('a note is read with its passage, source, page and tags', () => {
  assert.deepEqual(readNote(rest.raw, rest.id), { id: rest.id, title: 'Restless heart',
    quote: 'You have made us for yourself, and our heart is restless until it rests in you.', source: 'Augustine, *Confessions*', page: '3', tags: ['desire', 'rest'] });
  assert.equal(proseWords('---\na: b\n---\n# One two\n\nThree [[four|five]].[^1]\n\n[^1]: Not counted.\nSource: Nor this.'), 4);
});

test('the overview shows each chapter, the research it has not used yet, and how each source is used', () => {
  const overview = deskOverview({ title: 'Thesis', sources: [confessions, city], chapters: [
    { id: 'c1', title: 'Desire', notes: [rest, memory], target: 50,
      text: '## Desire\n\nAugustine writes that "our heart is restless until it rests in you."[^cite-1] Later he turns to the self.[^cite-2]\n\n[^cite-1]: Augustine, *Confessions*, 3.\n[^cite-2]: Augustine, *Confessions*.' },
    { id: 'c2', title: 'Cities', notes: [twoCities],
      text: '## Cities\n\nSee [[Two loves]]. Others disagree.[^cite-1]\n\n[^cite-1]: Peter Brown, *Augustine of Hippo*, 312.' },
  ] });
  assert.equal(overview.chapters[0].words, 19);
  assert.deepEqual({ ...overview.chapters[0], words: 0 }, { id: 'c1', title: 'Desire', words: 0, target: 50, notes: 2, used: 1,
    unused: [{ id: 'Research/Memory.md', title: 'Memory palace' }], cited: 2, sources: 1, pagesMissing: 1 });
  assert.deepEqual({ ...overview.chapters[1], words: 0 }, { id: 'c2', title: 'Cities', words: 0, target: null, notes: 1, used: 1, unused: [], cited: 1, sources: 1, pagesMissing: 0 });
  assert.deepEqual(overview.sources, [
    { id: confessions.id, title: 'Confessions', author: 'Augustine', cites: 2, chapters: ['Desire'], pages: ['3'], notes: 2 },
    { id: city.id, title: 'City of God', author: 'Augustine', cites: 0, chapters: [], pages: [], notes: 1 },
  ]);
  assert.deepEqual(overview.uncited, [{ label: 'Peter Brown, Augustine of Hippo', cites: 1 }], 'cited, but not in the source library');
});

test('a theme puts what each source says side by side', () => {
  const themes = deskThemes([rest, memory, twoCities, mine], '#desire');
  assert.deepEqual(themes.tags.map(tag => [tag.tag, tag.notes, tag.sources]), [['desire', 4, 3], ['memory', 1, 1], ['rest', 1, 1]]);
  assert.deepEqual(themes.groups.map(group => [group.source, group.notes.map(note => note.title)]), [
    ['Augustine, City of God', ['Two loves']], ['Augustine, Confessions', ['Restless heart', 'Memory palace']], ['Your own notes', ['My hunch']]]);
  assert.deepEqual(deskThemes([rest]).groups, []);
});
