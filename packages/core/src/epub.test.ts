// Ported from Swift's Tests/Book (EPUBBook): EPUB 3 and EPUB 2 books open with their chapters,
// contents, printed pages and citation; highlights cite the printed page or the heading before them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32, deflateRawSync } from 'node:zlib';
import { chapterFor, locationLabel, openBook, suggestedCitation } from './epub.ts';
import { readZip } from './zip.ts';
import { XMLTree } from './xml.ts';

/** A zip like /usr/bin/zip writes: mimetype first and stored, the rest deflated. */
export function makeZip(files: Record<string, string | Uint8Array>): Uint8Array {
  const names = Object.keys(files).sort((a, b) => (a === 'mimetype' ? -1 : b === 'mimetype' ? 1 : a < b ? -1 : 1));
  const locals: Buffer[] = [], centrals: Buffer[] = [];
  let offset = 0;
  for (const name of names) {
    const data = Buffer.from(files[name]);
    const stored = name === 'mimetype';
    const body = stored ? data : deflateRawSync(data);
    const nameBytes = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(stored ? 0 : 8, 8);
    local.writeUInt32LE(crc32(data) >>> 0, 14); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(stored ? 0 : 8, 10);
    central.writeUInt32LE(crc32(data) >>> 0, 16); central.writeUInt32LE(body.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, body);
    centrals.push(central, nameBytes);
    offset += 30 + nameBytes.length + body.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(names.length, 8); end.writeUInt16LE(names.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, directory, end]));
}

const container = '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>';

export const smartNotes = makeZip({
  mimetype: 'application/epub+zip',
  'META-INF/container.xml': container,
  'OEBPS/content.opf': `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:title>How to Take Smart Notes</dc:title><dc:creator>Sönke Ahrens</dc:creator><dc:date>2017-02-24</dc:date></metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="c1" href="text/one.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="text/two%20b.xhtml" media-type="application/xhtml+xml"/>
<item id="css" href="style.css" media-type="text/css"/></manifest>
<spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>`,
  'OEBPS/nav.xhtml': `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body>
<nav epub:type="toc"><ol><li><a href="text/one.xhtml">Introduction</a><ol><li><a href="text/one.xhtml#slip">The Slip Box</a></li></ol></li>
<li><a href="text/two%20b.xhtml">Everything You Need to Know</a></li></ol></nav>
<nav epub:type="page-list"><ol><li><a href="text/one.xhtml#p1">1</a></li><li><a href="text/one.xhtml#p2">2</a></li><li><a href="text/two%20b.xhtml#p3">3</a></li></ol></nav>
</body></html>`,
  'OEBPS/text/one.xhtml': '<html xmlns="http://www.w3.org/1999/xhtml"><body><span id="p1"/><h1>Introduction</h1><p>Writing is thinking.</p><span id="p2"/><h2 id="slip">The Slip Box</h2><p>Luhmann kept two boxes.</p></body></html>',
  'OEBPS/text/two b.xhtml': '<html xmlns="http://www.w3.org/1999/xhtml"><body><span id="p3"/><h1>Everything</h1><p>Notes.</p></body></html>',
  'OEBPS/style.css': 'p { margin: 0 }',
});

export const bibleBook = makeZip({
  mimetype: 'application/epub+zip',
  'META-INF/container.xml': container,
  'OEBPS/content.opf': `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
<dc:title>Ignatius Catholic Study Bible</dc:title><dc:creator opf:role="aut">Hahn, Scott; Mitch, Curtis</dc:creator><dc:date>2018-12-21</dc:date></metadata>
<manifest><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="a" href="index_split_000.html" media-type="application/xhtml+xml"/>
<item id="b" href="index_split_001.html" media-type="application/xhtml+xml"/></manifest><spine toc="ncx"><itemref idref="a"/><itemref idref="b"/></spine></package>`,
  'OEBPS/toc.ncx': `<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap>
<navPoint id="n1"><navLabel><text>The Gospel According to Matthew</text></navLabel><content src="index_split_000.html#m"/>
<navPoint id="n2"><navLabel><text>Commentary on Matthew</text></navLabel><content src="index_split_001.html#c"/></navPoint></navPoint>
</navMap></ncx>`,
  'OEBPS/index_split_000.html': '<html xmlns="http://www.w3.org/1999/xhtml"><body><h2 id="m">Matthew</h2><p>The book of the genealogy.</p></body></html>',
  'OEBPS/index_split_001.html': '<html xmlns="http://www.w3.org/1999/xhtml"><body><p>Before.</p><h2 id="c">Commentary</h2><p>1:1 book of the genealogy.</p></body></html>',
});

test('EPUB 3: chapters, contents, printed pages, citation (Swift)', async () => {
  const { book, archive } = await openBook(smartNotes, 'ahrens.epub');
  assert.deepEqual([book.title, book.author, book.year], ['How to Take Smart Notes', 'Sönke Ahrens', '2017']);
  assert.equal(book.chapters.length, 2);
  assert.equal(book.chapters[1].href, 'text/two b.xhtml');
  assert.equal(book.chapters[1].path, 'OEBPS/text/two b.xhtml');
  assert.ok(archive.has(book.chapters[1].path));
  assert.deepEqual(book.toc.map(entry => entry.title), ['Introduction', 'The Slip Box', 'Everything You Need to Know']);
  assert.deepEqual([book.toc[1].chapter, book.toc[1].fragment, book.toc[1].depth], [0, 'slip', 1]);
  assert.deepEqual(book.pages.map(page => page.label), ['1', '2', '3']);
  assert.equal(book.pages[2].chapter, 1);
  assert.equal(book.pages[1].fragment, 'p2');
  assert.equal(locationLabel(book, 1, 1, 0), '2', 'a printed page wins');
  assert.deepEqual(suggestedCitation(book), { author: 'Ahrens', title: 'How to Take Smart Notes', year: '2017' });
  assert.equal(chapterFor(book, book.chapters[1].path), 1);
});

test('EPUB 2 (NCX) without page numbers: cite the heading before the passage (Swift)', async () => {
  const { book } = await openBook(bibleBook, 'bible.epub');
  assert.deepEqual(book.toc.map(entry => entry.title), ['The Gospel According to Matthew', 'Commentary on Matthew']);
  assert.equal(book.toc[1].depth, 1);
  assert.equal(book.pages.length, 0);
  assert.equal(locationLabel(book, null, 1, 1), '“Commentary on Matthew”');
  assert.equal(locationLabel(book, null, null, 1), '“The Gospel According to Matthew”', 'no heading yet in this chapter: the last one before it');
  assert.equal(locationLabel({ ...book, toc: [] }, null, null, 1), 'ch. 2');
  assert.deepEqual(suggestedCitation(book), { author: 'Hahn and Mitch', title: 'Ignatius Catholic Study Bible', year: '2018' });
});

test('books that are not EPUBs are refused with Swift’s messages', async () => {
  await assert.rejects(openBook(new TextEncoder().encode('not a zip'), 'x.epub'), /couldn't be unpacked/);
  await assert.rejects(openBook(makeZip({ mimetype: 'application/epub+zip' }), 'x.epub'), /no META-INF\/container.xml/);
  await assert.rejects(openBook(makeZip({ 'META-INF/container.xml': container }), 'x.epub'), /package file is missing/);
  await assert.rejects(openBook(makeZip({ 'META-INF/container.xml': container, 'OEBPS/content.opf': '<package><spine/></package>' }), 'x.epub'), /no readable chapters/);
});

test('zip entries read back, stored and deflated; XML keeps text order and entities', async () => {
  const archive = readZip(makeZip({ mimetype: 'application/epub+zip', 'a/b.txt': 'é'.repeat(500) }));
  assert.deepEqual(archive.names(), ['mimetype', 'a/b.txt']);
  assert.equal(new TextDecoder().decode(await archive.read('mimetype')), 'application/epub+zip');
  assert.equal(new TextDecoder().decode(await archive.read('a/b.txt')), 'é'.repeat(500));
  const tree = XMLTree.parse('<!DOCTYPE x [<!ENTITY y "z">]><a x="1 &amp; 2"><!-- c --><b>one</b> two <![CDATA[<three>]]> &#8220;&#x201D;</a>')!;
  assert.equal(tree.first('a')!.attributes.x, '1 & 2');
  assert.equal(tree.first('a')!.text, 'one two <three> “”');
});
