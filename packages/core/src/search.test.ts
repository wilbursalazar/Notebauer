// Ported from tauri/vault-core search.rs tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { nodeFileSystem } from './node/node-fs.ts';
import { Session } from './session.ts';

async function withSession(files: Record<string, string>, run: (session: Session, root: string) => Promise<void>) {
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-ts-search-'));
  try {
    for (const [file, text] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await writeFile(path.join(root, file), text);
    }
    const session = new Session(await nodeFileSystem(root));
    await session.library();
    await run(session, root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function save(session: Session, id: string, expected: string, text: string) {
  session.remember(id, await session.vault.save(id, expected, text));
}

test('wiki backlinks are unambiguous and follow saved index changes', () => {
  const id = 'Quick/Source.md';
  const text = '# Source\n\n[[Book]]\n\nRead [[../Research/Book.md#Heading|the book]].\n[[Research/Book]]\n\n`[[Quick/Book]]`\n![[Quick/Book]]\n\\[[Quick/Book]]\n~~~\n[[Quick/Book]]\n~~~~\n';
  return withSession({ 'Research/Book.md': '# Research Book', 'Quick/Book.md': '# Quick Book', [id]: text }, async (session, root) => {
    assert.deepEqual(session.index.linksFor(id).outgoing, ['Research/Book.md']);
    assert.deepEqual(session.index.linksFor('Research/Book.md').incoming, [[id, 'Read [[../Research/Book.md#Heading|the book]].']]);
    assert.deepEqual(session.index.linksFor('Quick/Book.md').incoming, []);
    await save(session, id, text, '# Source\n\n[[Quick/Book]]\n');
    assert.deepEqual(session.index.linksFor('Research/Book.md').incoming, []);
    assert.deepEqual(session.index.linksFor(id).outgoing, ['Quick/Book.md']);
    await writeFile(path.join(root, 'Book.md'), '# Root Book');
    await session.library();
    await save(session, id, '# Source\n\n[[Quick/Book]]\n', '# Source\n\n[[/Book]]\n');
    assert.deepEqual(session.index.linksFor(id).outgoing, ['Book.md']);
  });
});

test('indexes native queries and updates only the saved card', () => {
  const first = '23-Primary.md';
  const initial = '---\ncard_id: "235/7a"\n---\n# Reading notes\nRésumé archive #Guides/Study #Quote\n`#Syntax`\n~~~typst\n#Ignored\n~~~\n';
  return withSession({
    [first]: initial,
    'Another.md': '# Another\n#Guides/StudyExtra #Quote #Syntax',
    'Manuscripts/Chapter.md': '# Chapter\nRésumé archive #Quote',
  }, async session => {
    assert.deepEqual(session.search('#GUIDES/Study résumé archive #quote', false).ids, [first]);
    assert.deepEqual(session.search('235/7A', false).ids, [first]);
    assert.deepEqual(session.search('#syntax', false).ids, ['Another.md']);
    assert.deepEqual(session.search('#ignored', false).ids, []);
    assert.deepEqual(session.search('résumé archive', true).ids, ['Manuscripts/Chapter.md']);
    await save(session, first, initial, '# Revised\nNew text #new');
    assert.deepEqual(session.search('#Guides/Study', false).ids, []);
    assert.deepEqual(session.search('new text #new', false).ids, [first]);
    assert.deepEqual(session.search('#syntax', false).ids, ['Another.md']);
  });
});

test('index subjects resolve link titles and numbers for printing', () => withSession({
  'Zettel/21-Memory.md': '---\ncard_id: "21"\n---\n# Memory',
  'Quick/Topics.md': '---\ncardify_index: true\n---\n# Topics\n\n- [[21-Memory]]',
}, async session => {
  assert.equal(session.index.findIndexSubject('TOPICS'), 'Quick/Topics.md');
  const [subject] = session.index.indexSubjects('memory');
  assert.equal(subject.id, 'Quick/Topics.md');
  assert.deepEqual(subject.links[0], { destination: '21-Memory', label: '21-Memory', target: 'Zettel/21-Memory.md', title: 'Memory', number: '21' });
  assert.equal(session.index.indexReference('Zettel/21-Memory.md'), '21-Memory');
}));

// Ported from Swift's Tests/QuickCapture (Quick Open ranking).
test('Go to Card ranks like Swift QuickOpen', () => withSession({
  'Zettel/2-3-Retrieval beats rereading.md': '---\ncard_id: "2/3"\n---\n# Retrieval beats rereading\n\n',
  'Quick/Spaced retrieval practice.md': '# Spaced retrieval practice\n\n',
  'Zettel/2-1b-Links make serendipity.md': '---\ncard_id: "2/1b"\n---\n# Links make serendipity\n\nretrieval of distant cards',
  'Research/Rereading feels productive.md': '# Rereading feels productive\n\n',
}, async session => {
  const titles = (query: string, limit?: number) => session.index.quickOpen(query, null, limit).map(id => session.index.title(id));
  assert.deepEqual(titles('retrieval'), ['Retrieval beats rereading', 'Spaced retrieval practice', 'Links make serendipity']);
  assert.equal(titles('2/1b')[0], 'Links make serendipity');
  assert.deepEqual(titles('rereading retrieval'), ['Retrieval beats rereading']);
  assert.deepEqual(titles('  '), []);
  assert.deepEqual(titles('nothing like this'), []);
  assert.equal(titles('re', 2).length, 2);
  // The folder counts as part of the path.
  assert.deepEqual(titles('Quick'), ['Spaced retrieval practice']);
}));

test('cards that fit a piece of writing share its telling words, not its common ones', () => withSession({
  'Research/The mind wanders by design.md': '# The mind wanders by design\n\nNo voluntary attention sustained for long. A reader who drifts is not failing.',
  'Research/Habit needs cues.md': '# Habit needs cues\n\nRepetition would make another one.',
  'Research/Trust.md': '# Trust\n\nCounsel among friends.',
}, async session => {
  const titles = (text: string) => session.index.fitting(text).map(id => session.index.title(id));
  assert.deepEqual(titles('A reader who is drifting has not failed'), ['The mind wanders by design']);
  assert.deepEqual(titles('Coming to an understanding of ounsels'), [], 'the start of a word, not its middle');
  assert.deepEqual(titles('This would make another one through something'), []);
  assert.deepEqual(titles(''), []);
  assert.deepEqual(session.index.quickOpen('voluntary attention', false), ['Research/The mind wanders by design.md']);
}));

test('structured queries combine metadata and content, page through results and reflect index changes', () => withSession({
  'Research/One.md': '# Café\n\nEvidence #Primary #Notes',
  'Research/Sub/Two.md': '# Other\n\nEvidence #Primary #Notes',
  'Researcher/Three.md': '# Outside\n\nEvidence #Primary #Notes',
  'Research/Four.md': '# Different\n\nEvidence #Primary',
}, async session => {
  const query = { body: 'EVIDENCE', folder: 'research/', kind: 'research', tags: ['#primary', 'NOTES'] };
  const first = session.index.queryCards({ ...query, limit: 1 });
  const second = session.index.queryCards({ ...query, offset: 1, limit: 1 });
  assert.equal(first.hasMore, true);
  assert.equal(second.hasMore, false);
  assert.deepEqual([...first.cards, ...second.cards].map(card => card.path).sort(), ['Research/One.md', 'Research/Sub/Two.md']);
  assert.deepEqual(session.index.queryCards({ ...query, match: 'CAFE\u0301' }).cards, [
    { path: 'Research/One.md', title: 'Café', kind: 'research', number: null, tags: ['primary', 'notes'] },
  ]);
  session.remember('Research/One.md', '# Updated');
  session.forget('Research/Sub/Two.md');
  session.remember('Notebauer/Add-ons/hidden.md', '# Updated');
  session.remember('.private/Card.md', '# Updated');
  assert.deepEqual(session.index.queryCards(query).cards, []);
  assert.equal(session.index.queryCards({ match: 'updated' }).cards.length, 1);
  assert.equal(session.index.queryCards({ match: 'One.md' }).cards[0].title, 'Updated');
  for (const bad of [null, { offset: -1 }, { limit: 101 }, { limit: 0.1 }, { tags: ['#'] }, { tags: [1] },
    { folder: true }, { match: 'a'.repeat(513) }, { unknown: true }]) assert.throws(() => session.index.queryCards(bad));
}));

test('connected cards: linked either way, but a link to a Bibliography source does not count', () => withSession({
  'Bibliography/Augustine — Confessions.md': '# Confessions\n',
  'Research/Quote.md': '# Quote\n\nSource card: [[Augustine — Confessions]]\n',
  'Research/Linked.md': '# Linked\n\nSee [[Answer]].\n',
  'Zettel/Answer.md': '# Answer\n',
  'Quick/Alone.md': '# Alone\n',
}, async session => {
  assert.deepEqual(session.index.connectedIds().sort(), ['Research/Linked.md', 'Zettel/Answer.md']);
}));

test('filter a research query by folder, type, source and tags without matching prose as a citation', () =>
  withSession({
    'Research/Church Fathers/Grace.md': '# Grace\n#patristics #latin\nSource: Augustine, Confessions\n',
    'Research/Church Fathers/Other.md': '# Grace\n#patristics #latin\nAugustine\n',
    'Quick/Loose.md': '# Grace\n#patristics #latin\n[^1]: Augustine, Confessions\n',
  }, async session => {
    assert.deepEqual(session.search('folder:"Research/Church Fathers" type:research source:Augustine #latin #patristics grace', false).ids,
      ['Research/Church Fathers/Grace.md']);
    assert.deepEqual(session.search('type:quick source:"Augustine, Confessions"', false).ids, ['Quick/Loose.md']);
    assert.deepEqual(session.search('folder:Research/Church', false).ids, []);
    assert.deepEqual(session.index.quickOpen('grce', null).length, 3);
  }));

test('a search puts the card with most to say first, takes words in any order, and "quotes" keep them together', () => withSession({
  'A/Passing.md': '# Passing\n\n' + 'Other matters fill this card. '.repeat(20) + 'Memory comes up once.',
  'B/About.md': '# About\n\nMemory keeps; memory loses; memory sorts what the ear forgets.',
  'C/Memory palace.md': '# Memory palace\n\nRooms.',
  'D/Phrase.md': '# Phrase\n\nWhat it loses, memory invents.',
}, async session => {
  const ids = (query: string) => session.search(query, null).ids;
  assert.deepEqual(ids('memory'), ['C/Memory palace.md', 'B/About.md', 'D/Phrase.md', 'A/Passing.md']);
  assert.deepEqual(ids('loses memory').sort(), ['B/About.md', 'D/Phrase.md']);
  assert.deepEqual(ids('"memory loses"'), ['B/About.md']);
  assert.deepEqual(ids('\u201cmemory loses\u201d'), ['B/About.md']);
  assert.deepEqual(ids('"memory lo'), ['B/About.md'], 'before the closing quote');
  assert.equal(session.search('memory', null).ranked, true);
  assert.deepEqual(session.search('folder:B', null), { ids: ['B/About.md'], ranked: false });
}));

test('a slip, an ending or an accent still finds the card, and only when nothing matches as typed', () => withSession({
  'Drift.md': '# Drift\n\nThe mind wanders; attention is voluntary. It\u2019s retrieval that lasts.',
  'Cafe.md': '# Caf\u00e9 r\u00e9sum\u00e9\n\nTalk.',
  'Friend.md': '# Friend\n\nCounsel.',
}, async session => {
  const found = (query: string) => session.index.quickOpen(query, null).map(id => session.index.title(id));
  for (const query of ['atention', 'attetnion', 'voluntry attention', 'wandering', 'attention wandering', 'retreival', 'retreiv', "it's retrieval"]) {
    assert.deepEqual(found(query), ['Drift'], query);
    assert.deepEqual(session.search(query, null).ids, ['Drift.md'], query);
  }
  assert.deepEqual(found('cafe resume'), ['Caf\u00e9 r\u00e9sum\u00e9']);
  assert.deepEqual(found('freind'), ['Friend']);
  assert.deepEqual(session.index.lookUp('atention', null).words, ['attention']);
  assert.deepEqual(session.search('zebra', null).ids, []);
  assert.deepEqual(session.search('attention zebra', null).ids, []);
  assert.deepEqual(session.search('tlak', null).ids, ['Cafe.md']);
  assert.deepEqual(session.search('valk', null).ids, [], 'a short word keeps its first letter');
}));

test('a highlight finds the card made from it exactly, never the nearest', () => withSession({
  'Made.md': '# Made\n\n[^1]: Book, [4](/Book.pdf#page=4&highlight=AbCd1234).\n',
}, async session => {
  assert.deepEqual(session.index.containing('highlight=AbCd1234'), ['Made.md']);
  assert.deepEqual(session.index.containing('highlight=AbCd1235'), []);
}));
