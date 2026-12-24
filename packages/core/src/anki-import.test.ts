import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { deflateRawSync, zstdCompressSync } from 'node:zlib';
import { deckFolder, guessTable, notesFromCard, parseRows, planImport, readAnkiText, tableNotes, toMarkdown } from './anki-import.ts';
import { readAnkiPackage } from './node/anki-package.ts';

const nothing = { guids: [], keys: [] };
const plan = (text: string, name = 'Notes.txt', deck = 'Anki') => planImport(readAnkiText(text, name).notes!, nothing, { deck });
const row = (...cells: string[]) => `${cells.map(cell => /["\t\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell).join('\t')}\n`;
const HEAD = '#separator:tab\n#html:true\n#guid column:1\n#notetype column:2\n#deck column:3\n#tags column:7\n';

test('a mixed export comes in whole: every note is judged by what it holds, and an odd one stops nothing', () => {
  const result = plan(HEAD
    + row('1', 'Basic', 'History::Rome', 'Capital?', 'Rome', '', 'a b')
    + row('2', 'Basic (and reversed card)', 'History', 'A', 'B', '', '')
    + row('3', 'Basic (type in the answer)', 'History', 'Q', 'Ans', '', '')
    + row('4', 'Cloze', 'History', 'Nicaea met in {{c1::325}}', 'Extra', '', '')
    + row('5', 'Vocab', 'Greek', 'logos', 'word', 'noun', '')
    + row('6', 'Basic (optional reversed card)', 'History', 'Both', 'Ways', 'y', '')
    + row('7', 'Basic (optional reversed card)', 'History', 'One', 'Way', '', '')
    + row('8', 'Básico', 'History', 'x3', 'y3', '', '')
    + row('9', 'Basic', 'History', 'Say {{c1::x}}', 'y', '', '')
    + row('10', 'Image Occlusion', 'H', '{{c1::image-occlusion:rect:left=.1}}', '<img src="a.png">', 'Head', '')
    + row('11', 'Basic', 'H', 'Map', '<img src="m.png">', '', '')
    + row('12', 'Basic', 'H', 'word', 'said [sound:a.mp3]', '', '')
    + row('13', 'Basic', 'H', 'No answer', '', '', ''));
  assert.deepEqual(result.cards.map(card => [card.type, card.front, card.back]), [
    ['basic', 'Capital?', 'Rome'], ['reverse', 'A', 'B'], ['typed', 'Q', 'Ans'], ['cloze', 'Nicaea met in {{c1::325}}', 'Extra'],
    ['basic', 'logos', 'word\n\nnoun'], ['reverse', 'Both', 'Ways'], ['basic', 'One', 'Way'], ['basic', 'x3', 'y3'],
    ['cloze', 'Say {{c1::x}}', 'y'], ['basic', 'word', 'said']]);
  assert.deepEqual(result.skipped, [{ reason: 'occlusion', text: 'Head' }, { reason: 'picture', text: 'Map' }, { reason: 'back', text: 'No answer' }]);
  assert.equal(result.incomplete, 1);
  assert.deepEqual(result.decks, ['Greek', 'H', 'History', 'History/Rome']);
  assert.equal(result.cards[0].tags, 'a b');
});

test('field names from the export label what goes under the answer', () => {
  const result = plan('#separator:tab\n#html:true\n#notetype column:1\n#columns:Type\tWord\tMeaning\tPart of speech\tExample\n'
    + row('Vocab', 'logos', 'word', 'noun', '<ul><li>one</li><li>two</li></ul>') + row('Vocab', 'lego', 'I say', '', ''));
  assert.equal(result.cards[0].back, 'word\n\n**Part of speech:** noun\n\n**Example**\n\n- one\n- two');
  assert.equal(result.cards[1].back, 'I say');
  assert.deepEqual(result.decks, ['Anki']);
});

test('real exports written by Anki 25.09, notes and cards', () => {
  const notes = plan("#separator:tab\n#html:true\n#guid column:1\n#notetype column:2\n#deck column:3\n#tags column:6\nMv=_yJ?.=:\tBasic\tHistory::Rome\tWho won at the Milvian Bridge?\tConstantine, in <b>312</b>\temperors rome\nhbI_=Ps&)O\tBasic (and reversed card)\tHistory\tNicaea\tFirst council, 325<br>Against Arius\t\nd)L!)N[gzl\tBasic (type in the answer)\tHistory::Rome\tCapital of the East?\tConstantinople\tcities\nEX=CYV|<ve\tCloze\tLatin\t{{c1::Tolle}}, lege\t\"Augustine, \"\"Confessions\"\" 8.12 &amp; more\"\t\nA(5t!Q>MGx\tBasic\tDefault\t\"Has\ta tab; and \"\"quotes\"\"\"\t\"Line one\nline two\"\t\n");
  assert.deepEqual(notes.cards.map(card => [card.deck, card.type, card.front, card.back]), [
    ['History/Rome', 'basic', 'Who won at the Milvian Bridge?', 'Constantine, in **312**'],
    ['History', 'reverse', 'Nicaea', 'First council, 325\nAgainst Arius'],
    ['History/Rome', 'typed', 'Capital of the East?', 'Constantinople'],
    ['Latin', 'cloze', '{{c1::Tolle}}, lege', 'Augustine, "Confessions" 8.12 & more'],
    ['Default', 'basic', 'Has\ta tab; and "quotes"', 'Line one\nline two']]);
  const cards = plan("#separator:tab\n#html:true\nNicaea\tFirst council, 325<br>Against Arius\n\"<span class=\"\"cloze\"\" data-cloze=\"\"Tolle\"\" data-ordinal=\"\"1\"\">[...]</span>, lege\"\t\"<span class=\"\"cloze\"\" data-ordinal=\"\"1\"\">Tolle</span>, lege<br>\nAugustine\"\n");
  assert.deepEqual([cards.cards[1].type, cards.cards[1].front, cards.cards[1].back], ['cloze', '{{c1::Tolle}}, lege', 'Augustine']);
});

test('Anki’s HTML becomes the card’s own formatting', () => {
  const same: Array<[string, string]> = [
    ['<div>a</div><div>b</div>', 'a\nb'], ['<div>a</div><div><br></div><div>b</div>', 'a\n\nb'],
    ['<ul><li>One</li><li>Two<ol><li>In <b>bold </b>x</li></ol></li></ul>', '- One\n- Two\n  1. In **bold** x'],
    ['<span style="color:red">Red</span> &mdash; \\(x^2\\) H<sub>2</sub>O', 'Red — $x^2$ H<sub>2</sub>O'],
    ['<span style="background-color: rgb(255, 255, 0);">key</span> <span style="background-color: rgb(255, 255, 255);">not</span>', '==key== not'],
    ['<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>x|y</td></tr></table>', '| A | B |\n| --- | --- |\n| 1 | x\\|y |'],
    ['a < b & c > d', 'a < b & c > d'], ['&lt;b&gt; caf&eacute;', '<b> café'], ['<style>.x{}</style><script>alert(1)</script>Safe', 'Safe'],
    ['<b>one<br>two</b>', '**one**\n**two**'], ['[$$]a^2[/$$]', '$$a^2$$'],
  ];
  for (const [html, markdown] of same) assert.equal(toMarkdown(html), markdown, html);
  assert.equal(toMarkdown('a <b>b</b>', false), 'a <b>b</b>');
});

test('files that aren’t quite CSV, plain tables and damaged headers', () => {
  assert.deepEqual(parseRows('a "b" c,d\n"x, ""y""",z\n"open,e\n\n', ','), [['a "b" c', 'd'], ['x, "y"', 'z'], ['"open', 'e']]);
  assert.equal(readAnkiText('Q,A', 'x.csv').notes, null);
  const rows = parseRows('Tags,Answer,Question,Source\nrome,Rome,Capital?,Livy\n', ',');
  const map = guessTable(rows);
  assert.deepEqual(map, { header: true, front: 2, back: 1, tags: 0 });
  const [card] = planImport(tableNotes(rows, map), nothing, { deck: 'World/Italy' }).cards;
  assert.deepEqual([card.deck, card.front, card.back, card.tags], ['World/Italy', 'Capital?', 'Rome\n\n**Source:** Livy', 'rome']);
  assert.deepEqual(guessTable([['Rome?', 'Italy']]), { header: false, front: 0, back: 1, tags: -1 });
  assert.throws(() => readAnkiText('#separator:tab\n#deck column:2\n#tags column:2\na\tb'), /damaged/);
  assert.throws(() => readAnkiText('#separator:tab\n'), /no notes/);
});

test('a second import adds only what is new', () => {
  const text = HEAD + row('1', 'Basic', 'D', 'Q', 'A', '', '') + row('2', 'Basic', 'D', 'Q', 'Another', '', '');
  const first = plan(text);
  assert.equal(first.cards.length, 2, 'Anki’s own IDs tell two notes with one question apart');
  const again = planImport(readAnkiText(text).notes!, { guids: first.cards.map(card => card.guid), keys: [] }, { deck: 'D' });
  assert.deepEqual([again.cards.length, again.duplicates], [0, 2]);
  const plain = planImport(tableNotes([['Q', 'A'], ['Q', 'B']], { header: false, front: 0, back: 1, tags: -1 }), nothing, { deck: 'D' });
  assert.deepEqual([plain.cards.length, plain.duplicates], [1, 1]);
});

test('decks become folders, and never land among the expositions', () => {
  assert.equal(deckFolder('A::B/C: d'), 'A/B C d');
  assert.equal(deckFolder('A::B', 'School'), 'School/A/B');
  assert.equal(deckFolder('Manuscripts::Greek'), 'Flashcards/Manuscripts/Greek');
  assert.equal(deckFolder(''), 'Default');
});

test('a card’s Q and A lines, tables and hidden words become flashcards', () => {
  const notes = notesFromCard('Q: One?\n\nA: 1\n```\nQ: no\nA: no\n```\nRome is in {{hide:Italy|country}}.\n`{{hide:no}}`\n',
    [{ header: ['Word', 'Meaning', 'Kind'], rows: [['logos', 'a\\|b', 'noun'], ['blank', '', '']] }]);
  const result = planImport(notes, nothing, { deck: 'D' });
  assert.deepEqual(result.cards.map(card => [card.front, card.back]), [['One?', '1'], ['Rome is in {{c1::Italy::country}}.', ''], ['logos', 'a|b\n\n**Kind:** noun']]);
  assert.equal(result.skipped.length, 1);
});

// ---------- deck files ----------

function zip(files: Record<string, Uint8Array>): Buffer {
  const parts: Buffer[] = [], list: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of Object.entries(files)) {
    const title = Buffer.from(name), packed = deflateRawSync(data);
    const head = Buffer.alloc(30); head.writeUInt32LE(0x04034b50); head.writeUInt16LE(8, 8); head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(title.length, 26);
    const entry = Buffer.alloc(46); entry.writeUInt32LE(0x02014b50); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(packed.length, 20); entry.writeUInt32LE(data.length, 24); entry.writeUInt16LE(title.length, 28); entry.writeUInt32LE(offset, 42);
    parts.push(head, title, packed); list.push(entry, title); offset += 30 + title.length + packed.length;
  }
  const directory = Buffer.concat(list), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}
const field = (number: number, value: string | Uint8Array) => {
  const data = Buffer.from(value as string), size = [];
  let n = data.length; do { size.push((n > 127 ? 128 : 0) | (n & 127)); n >>= 7; } while (n);
  const tag = number * 8 + 2;
  return Buffer.concat([Buffer.from(tag < 128 ? [tag] : [(tag & 127) | 128, tag >> 7]), Buffer.from(size), data]);
};
const CRT = 1_700_000_000;

async function build(folder: string, modern: boolean): Promise<string> {
  const path = join(folder, `${modern}.db`), db = new DatabaseSync(path);
  const large = '1700000000123';
  db.exec(`CREATE TABLE col (id integer, crt integer, models text, decks text);
    CREATE TABLE notes (id integer primary key, guid text, mid integer, tags text, flds text);
    CREATE TABLE cards (id integer primary key, nid integer, did integer, ord integer, type integer, queue integer, due integer, ivl integer, factor integer, reps integer, lapses integer, odue integer, odid integer, data text)`);
  const templates = [['{{Greek}}', '{{FrontSide}}<hr id=answer>{{English}}{{Picture}}'], ['{{English}}', '{{Greek}}']];
  if (modern) {
    db.exec(`CREATE TABLE notetypes (id integer primary key, name text, config blob); CREATE TABLE fields (ntid integer, ord integer, name text COLLATE nocase , primary key (ntid, ord)) without rowid;
      CREATE TABLE templates (ntid integer, ord integer, name text COLLATE nocase , config blob, primary key (ntid, ord)) without rowid; CREATE TABLE decks (id integer primary key, name text)`);
    db.prepare('INSERT INTO col VALUES (1, ?, ?, ?)').run(CRT, '', '');
    db.prepare('INSERT INTO notetypes VALUES (?, ?, ?), (2, ?, ?), (3, ?, ?)').run(BigInt(large), 'Vocabulaire', new Uint8Array(), 'Lückentext', new Uint8Array([8, 1]), 'Eintippen?', new Uint8Array());
    ['V', 'R'].forEach((name, i) => db.prepare('INSERT INTO fields VALUES (3, ?, ?)').run(i, name));
    db.prepare('INSERT INTO templates VALUES (3, 0, ?, ?)').run('Card', Buffer.concat([field(1, '{{V}} {{type:R}}'), field(2, '{{V}}<hr id=answer>{{type:R}}')]));
    ['ID', 'Greek', 'English', 'Picture'].forEach((name, i) => db.prepare('INSERT INTO fields VALUES (?, ?, ?)').run(BigInt(large), i, name));
    ['Text', 'Extra'].forEach((name, i) => db.prepare('INSERT INTO fields VALUES (2, ?, ?)').run(i, name));
    templates.forEach(([q, a], i) => db.prepare('INSERT INTO templates VALUES (?, ?, ?, ?)').run(BigInt(large), i, 'Card', Buffer.concat([field(1, q), field(2, a)])));
    db.prepare('INSERT INTO decks VALUES (10, ?), (11, ?)').run('Greek\x1fNouns', 'Creeds');
  } else {
    db.prepare('INSERT INTO col VALUES (1, ?, ?, ?)').run(CRT, JSON.stringify({
      [large]: { name: 'Vocabulaire', type: 0, flds: ['ID', 'Greek', 'English', 'Picture'].map((name, ord) => ({ name, ord })), tmpls: templates.map(([qfmt, afmt], ord) => ({ qfmt, afmt, ord })) },
      2: { name: 'Lückentext', type: 1, flds: [{ name: 'Text', ord: 0 }, { name: 'Extra', ord: 1 }], tmpls: [{ qfmt: '{{cloze:Text}}', afmt: '{{cloze:Text}}{{Extra}}', ord: 0 }] },
      3: { name: 'Eintippen?', type: 0, flds: [{ name: 'V', ord: 0 }, { name: 'R', ord: 1 }], tmpls: [{ qfmt: '{{V}} {{type:R}}', afmt: '{{V}}<hr id=answer>{{type:R}}', ord: 0 }] },
    }), JSON.stringify({ 10: { name: 'Greek::Nouns' }, 11: { name: 'Creeds' } }));
  }
  const note = db.prepare('INSERT INTO notes VALUES (?, ?, ?, ?, ?)');
  note.run(BigInt(large), 'g"1', BigInt(large), ' noun ', ['001', 'λόγος [sound:logos.mp3]', '<b>word</b>', '<img src="a%20map (1).png">'].join('\x1f'));
  note.run(2, 'g2', 2, '', ['Nicaea met in {{c1::325}}, Chalcedon in {{c2::451}}', ''].join('\x1f'));
  note.run(3, 'g3', 3, '', ['Hauptstadt?', 'Rom'].join('\x1f'));
  const card = db.prepare('INSERT INTO cards VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  card.run(1, BigInt(large), 10, 0, 2, 2, 400, 30, 2500, 5, 1, 0, 0, '{"s":42.5,"d":6.1}');
  card.run(2, BigInt(large), 10, 1, 0, 0, 3, 0, 0, 0, 0, 0, 0, '');
  card.run(3, 2, 99, 1, 2, 2, 90, 12, 2240, 3, 0, 410, 11, '');
  card.run(4, 3, 11, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, '');
  db.close();
  // As Anki writes it: names sorted by a rule only Anki has.
  const collection = Buffer.from((await readFile(path)).toString('latin1').replaceAll('COLLATE nocase ', 'COLLATE unicase'), 'latin1'), image = Buffer.from('PNG'), sound = Buffer.from('MP3');
  const file = join(folder, `${modern}.apkg`);
  await writeFile(file, zip(modern ? {
    'collection.anki2': Buffer.from('not this one'), 'collection.anki21b': zstdCompressSync(collection), 0: zstdCompressSync(image), 1: zstdCompressSync(sound),
    media: zstdCompressSync(Buffer.concat(['a map (1).png', 'logos.mp3'].map(name => field(1, field(1, name))))),
  } : { 'collection.anki2': collection, media: Buffer.from(JSON.stringify({ 0: 'a map (1).png', 1: 'logos.mp3' })), 0: image, 1: sound }));
  return file;
}

for (const modern of [true, false]) test(`an Anki deck file (${modern ? 'today’s' : 'the older'} layout) brings its types, pictures, sound and progress`, async t => {
  const folder = await mkdtemp(join(tmpdir(), 'nb-apkg-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const deck = await readAnkiPackage(await build(folder, modern));
  t.after(() => deck.close());
  const result = planImport(deck.notes, nothing, { deck: 'Deck', media: deck.media });
  const [creed, typed, word] = result.cards;
  assert.deepEqual([typed.type, typed.front, typed.back], ['typed', 'Hauptstadt?', 'Rom']);
  assert.deepEqual([word.deck, word.type, word.guid, word.tags], ['Greek/Nouns', 'reverse', 'g%221', 'noun']);
  assert.equal(word.front, 'λόγος  [▶ logos.mp3](anki:logos.mp3)', 'the question is the field its template asks, not the first one');
  assert.equal(word.back, '**word**\n\n**Picture:** ![](anki:a%20map%20%281%29.png)');
  assert.deepEqual(word.media.sort(), ['a map (1).png', 'logos.mp3']);
  assert.deepEqual(Object.keys(word.schedules), ['forward']);
  assert.deepEqual([word.schedules.forward.stability, word.schedules.forward.difficulty, word.schedules.forward.due], [42.5, 6.1, (CRT + 400 * 86400) * 1000]);
  assert.deepEqual([creed.deck, creed.type, Object.keys(creed.schedules)[0], creed.schedules.c2.stability, creed.schedules.c2.due], ['Creeds', 'cloze', 'c2', 12, (CRT + 410 * 86400) * 1000]);
  assert.equal(Buffer.from((await deck.readMedia('a map (1).png'))!).toString(), 'PNG');
  assert.equal(await deck.readMedia('../secret'), null);
});

test('a file that isn’t a deck says so', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'nb-apkg-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await writeFile(join(folder, 'x.apkg'), 'hello');
  await assert.rejects(readAnkiPackage(join(folder, 'x.apkg')), /damaged/);
  await writeFile(join(folder, 'y.apkg'), zip({ 'collection.anki2': Buffer.from('not sqlite at all, really') }));
  await assert.rejects(readAnkiPackage(join(folder, 'y.apkg')), /damaged/);
});

test('Image Occlusion comes in as covered pictures, with its shapes, header and progress', () => {
  const notes = [{ guid: 'g1', type: 'Image Occlusion', deck: 'Maps', tags: '', html: true, schedules: { 1: { state: 'review' as const, due: 5, stability: 3, difficulty: 5, reps: 2, lapses: 0, last: 1, step: 0 } }, fields: [
    { name: 'Occlusion', value: '{{c1::image-occlusion:rect:left=.1:top=.2:width=.3:height=.1:oi=1}}<br>{{c2::image-occlusion:ellipse:left=.5:top=.5:rx=.1:ry=.05:oi=1}}<br>{{c3::image-occlusion:polygon:points=.1,.1 .3,.1 .2,.4}}<br>{{c0::image-occlusion:text:left=.1:top=.1:text=Hi}}' },
    { name: 'Image', value: '<img src="a map.png">' }, { name: 'Header', value: 'Which see?' }, { name: 'Back Extra', value: 'Pentarchy' }, { name: 'Comments', value: '' }] }];
  const result = planImport(notes, { guids: [], keys: [] }, { deck: 'X', media: ['a map.png'] });
  assert.deepEqual(result.skipped, []);
  const [card] = result.cards;
  assert.deepEqual([card.type, card.back, card.media, Object.keys(card.schedules)], ['picture', 'Pentarchy', ['a map.png'], ['c2']]);
  assert.equal(card.front, 'Which see?\n\n![](anki:a%20map.png)\n\n%% cover 1: 10 20 30 10 %%\n%% cover 2: 50 50 20 10, oval %%\n%% cover 3: 10 10 20 30, open %%');
  assert.deepEqual(planImport(notes, { guids: [], keys: [] }, { deck: 'X', media: [] }).skipped.map(item => item.reason), ['picture']);
});
