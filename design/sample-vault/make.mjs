// Makes the sample vault the website's pictures are taken in. Run: node design/sample-vault/make.mjs <new folder>
// One story: a passage in Darwin's autobiography (public domain) becomes a card, a thought, and a footnote in an essay.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { crc32 } from 'node:zlib';

const root = process.argv[2];
if (!root || existsSync(root)) throw new Error('Give a folder that does not exist yet.');
const put = (file, text) => { const at = path.join(root, file); mkdirSync(path.dirname(at), { recursive: true }); writeFileSync(at, text); };
const card = (file, body, number) => put(`${file}.md`, `---\n${number ? `card_id: "${number}"\n` : ''}kaster_filename: explicit\n---\n# ${file.split('/').pop().replace(/^[\d-]+[a-z\d]*-(?=[A-Z])/, '')}\n\n${body}\n`);

// ---- Research: what others wrote ----
const R = 'Research/Thinking on Paper/';
card(R + 'Four kinds of card for a thesis', 'Eco keeps separate files for bibliography, readings, ideas and quotations. The readings cards matter most: they hold the reference, a summary, passages worth quoting and his own comments.\n\nSource: Umberto Eco, *How to Write a Thesis*, ch. 4.\n\n#method');
card(R + 'Twenty-five thousand cards', 'Chernow puts everything on four-by-six index cards, about 25,000 by the time he begins to write. He arranges them in boxes to work out the flow of the story.\n\nSource: Ron Chernow, interview with Adam Grant, *ReThinking* (TED).\n\n#method');
card(R + 'Lists under separate headings', 'We should gather what has been written on a subject and set it down under separate headings.\n\nSource: Aristotle, *Topics*, I.14.\n\n#method');
card(R + 'A partner in conversation', 'Luhmann numbered every note and described the box as a partner in conversation.\n\nSource: Niklas Luhmann, “Communicating with Slip Boxes.”\n\n#method');
card(R + 'Novels on index cards', '> index cards are really the best kind of paper\n\nSource: Vladimir Nabokov, *Strong Opinions*.\n\nHe copied, expanded and rearranged his cards until they became the novel.\n\n#method');

// ---- Zettel: what you think ----
card('Zettel/1-One idea fits one card', 'A card with one idea can be linked, moved and argued with. A page of ideas can only be reread.\n\nNext to [[1-1-Small cards can change places]].', '1');
card('Zettel/1-1-Small cards can change places', 'Nabokov and Chernow both found the order of a book by moving cards.\n\n[[Novels on index cards]]\n[[Twenty-five thousand cards]]', '1/1');
card('Zettel/2-Paper argues back', 'A box that keeps what disagrees with you will raise the objection before your reader does.\n\nLuhmann called his [[A partner in conversation]].', '2');
card('Zettel/2-1-Keep the facts that disagree', 'What contradicts me is the first thing I forget. So it needs a card more than anything that agrees.\n\n#argument', '2/1');
card('Quick/Ask how Eco used color', 'Did he mark the cards or only the text?');
card('Quick/A card for every reading', 'Even the ones I did not finish.');

// ---- Debate: Aquinas, Summa Theologiae I, q. 2, a. 3 ----
const debate = (file, role, parent, stance) => put(`Debate/${file}.md`, `---\n${role === 'project' ? '' : `card_id: "${file.split(' ')[0]}"\n`}---\n# ${role === 'project' ? file : file.replace(/^\S+ /, '')}\n\n<!-- cardify:debate=${role} -->\n${parent ? `Primary parent: [[Debate/${parent}]]\n<!-- cardify:stance=${stance} -->\n` : role === 'project' ? '' : 'Debate project: [[Debate/God exists]]\n'}`);
debate('God exists', 'project');
debate('AFF-01 Whatever is in motion is put in motion by another', 'aff');
debate('AFF-01-EV-01 Fire makes wood hot', 'evidence', 'AFF-01 Whatever is in motion is put in motion by another', 'supports');
debate('AFF-02 Nothing is the cause of itself', 'aff');
debate('DEF-01 There is evil in the world', 'def');
debate('DEF-01-RE-01 He brings good even out of evil', 'reply', 'DEF-01 There is evil in the world', 'challenges');
debate('DEF-02 Nature and human will explain enough', 'def');
debate('DEF-02-RE-01 Nature is traced back to a first cause', 'reply', 'DEF-02 Nature and human will explain enough', 'challenges');

// ---- Exposition: the essay ----
put('Manuscripts/Thinking on Paper.md', `# Thinking on Paper

## Collecting

Before there is an argument there is a pile of notes. Umberto Eco gave each kind its own file.[^1] Ron Chernow had about 25,000 index cards by the time he began to write.[^2] Neither was tidying. They were making sure that a thing once noticed could be found again.

Aristotle gave the same advice to students of argument: gather what has been written, and set it down under separate headings.[^3]

## Arguing

A box of notes that only agrees with you is not much use. Charles Darwin had a rule for the facts that did not fit.

## Arranging

Vladimir Nabokov wrote his novels on cards and shuffled them until the order was right.

[^1]: Umberto Eco, *How to Write a Thesis*, ch. 4.
[^2]: Ron Chernow, interview with Adam Grant, *ReThinking* (TED).
[^3]: Aristotle, *Topics*, I.14.
`);
for (const [name, text] of [['Aristotle’s Headings', 'He told students of argument to gather what had been written.'], ['Darwin’s Portfolios', 'He filed his notes in large portfolios, one for each subject.'], ['Nabokov’s Cards', 'He could write the middle of a book before its beginning.']]) put(`Manuscripts/The Paper Mind/${name}.md`, `# ${name}\n\n${text}\n`);
put('Manuscripts/The Paper Mind/.kaster-order', 'Aristotle’s Headings.md\nDarwin’s Portfolios.md\nNabokov’s Cards.md\n');

// ---- The book ----
const zip = files => {
  const locals = [], centrals = []; let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text), title = Buffer.from(name), local = Buffer.alloc(30), central = Buffer.alloc(46), crc = crc32(data);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(title.length, 26);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(title.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, title, data); centrals.push(central, title); offset += 30 + title.length + data.length;
  }
  const directory = Buffer.concat(centrals), end = Buffer.alloc(22), count = Object.keys(files).length;
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
};
const page = body => `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body>${body}</body></html>`;
const chapter = readFileSync(new URL('darwin.txt', import.meta.url), 'utf8').trim().split(/\n\n+/).map(text => `<p>${text.replace(/\n/g, ' ')}</p>`).join('');
mkdirSync(path.join(root, 'Attachments'), { recursive: true });
writeFileSync(path.join(root, 'Attachments/Charles Darwin — Autobiography.epub'), zip({
  mimetype: 'application/epub+zip',
  'META-INF/container.xml': '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  'content.opf': '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>The Autobiography of Charles Darwin</dc:title><dc:creator>Charles Darwin</dc:creator><dc:date>1887</dc:date><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/></spine></package>',
  'nav.xhtml': page('<nav epub:type="toc" xmlns:epub="http://www.idpf.org/2007/ops"><ol><li><a href="a.xhtml">My Several Publications</a></li></ol></nav>'),
  'a.xhtml': page(`<h2>My Several Publications</h2>${chapter}`),
}));

// ---- Which cards belong to which section of the essay ----
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sections = [['Collecting', ['Four kinds of card for a thesis', 'Twenty-five thousand cards', 'Lists under separate headings']], ['Arguing', ['A partner in conversation']], ['Arranging', ['Novels on index cards']]];
put('.kaster-boards.json', JSON.stringify([{ id: id(1), name: 'Manuscript · Thinking on Paper', freeform: true, snap: false, groups: [], links: [], manuscript: 'Manuscripts/Thinking on Paper.md',
  piles: [['Thinking on Paper'], ...sections].map(([title], n) => ({ id: id(10 + n), title, sectionTitle: title, position: [20 + n * 360, 20], layer: 0 })),
  pins: sections.flatMap(([, cards], s) => cards.map((name, n) => ({ id: id(100 + s * 10 + n), path: R + name, position: [0, 0], pileID: id(11 + s), layer: 1 + s * 10 + n }))) }]));
console.log('Sample vault made in', root);
