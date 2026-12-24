import assert from 'node:assert/strict';
import test from 'node:test';
import { cardLink, fileLink, headingLine, matchWikiPdf, pdfLink, resolveCardLink, zoteroReaderLink } from './card-links.js';

const source = 'Quick/Source.md';
const local = { id: 'Quick/Next Card.md' };
const remote = { id: 'Research/Next Card.md' };
const cards = [local, remote];

test('dragged card links distinguish duplicated names including root notes', () => {
  const top = { id: 'Next Card.md' };
  const all = [...cards, top, { id: 'research/next card.md' }];
  for (const [card, target] of [[local, 'Quick/Next Card'], [remote, 'Research/Next Card'], [top, '/Next Card']]) {
    assert.equal(cardLink(card.id, all), `[[${target}]]`);
    assert.equal(resolveCardLink(target, true, source, all).entry, card);
  }
  assert.equal(cardLink(remote.id, [remote]), '[[Next Card]]');
});

test('dragged card links encode filename punctuation that wiki links reserve', () => {
  const entry = { id: 'Research/Claim [1] #draft (a).md' };
  const link = cardLink(entry.id, [entry]);
  const destination = '/Research/Claim%20%5B1%5D%20%23draft%20%28a%29.md';
  assert.equal(link, `[Claim \\[1\\] #draft (a)](${destination})`);
  assert.equal(resolveCardLink(destination, false, source, [entry]).entry, entry);
});

test('relative Markdown and explicit wiki links resolve in the source pane’s folder', () => {
  assert.deepEqual(resolveCardLink('Next%20Card.md#R%C3%A9sum%C3%A9', false, source, cards), {
    entry: local, heading: 'Résumé',
  });
  assert.equal(resolveCardLink('../Research/Next%20Card.md', false, source, cards).entry, remote);
  assert.equal(resolveCardLink('./Next Card#Heading', true, source, cards).entry, local);
  assert.throws(() => resolveCardLink('Next Card', true, source, cards), /More than one note/);
  assert.throws(() => resolveCardLink('../../Next%20Card.md', false, source, cards), /leaves the selected vault/);
});

test('same-card headings work in drafts and malformed fragments are rejected', () => {
  assert.deepEqual(resolveCardLink('#A%20heading', false, null, cards), { heading: 'A heading' });
  assert.throws(() => resolveCardLink('#', true, source, cards), /heading is empty/);
  assert.deepEqual(resolveCardLink('#^paragraph', true, source, cards), { heading: '^paragraph' });
  assert.throws(() => resolveCardLink('#%zz', false, source, cards), /link is invalid/);
});

test('a missing wiki card exposes its title, while missing Markdown and media links do not', () => {
  assert.deepEqual(resolveCardLink('Research/New card#Heading', true, source, cards), { newTitle: 'New card' });
  assert.throws(() => resolveCardLink('New%20card.md', false, source, cards), /note was not found/);
  assert.throws(() => resolveCardLink('Attachments/Missing.pdf', true, source, cards), /note was not found/);
  assert.throws(() => resolveCardLink('../Secret', true, source, cards), /path is not supported/);
});

test('heading lookup skips metadata and fenced code and matches case-insensitively', () => {
  const card = ['\uFEFF---', 'orientation: portrait', '# Résumé', '...', '~~~md', '# Résumé', '~~~', '   ## Résumé ##'].join('\r\n');
  assert.equal(headingLine(card, 're\u0301sume\u0301'), 8);
  assert.throws(() => headingLine(card, 'Missing'), /heading was not found/);
});

test('PDF links preserve page and highlight and resolve relative paths inside the vault', () => {
  assert.deepEqual(pdfLink('../Media/A%20Book.pdf#page=3&highlight=xyz', false, source), {
    id: 'Media/A Book.pdf', page: 3, highlight: 'xyz',
  });
  assert.equal(pdfLink('/Media/A%20Book.pdf#page=1', false, source).id, 'Media/A Book.pdf');
  // Book links (Swift's ReaderLinks.vaultLink): by chapter.
  assert.deepEqual(pdfLink('/Attachments/Bible.epub#chapter=2&highlight=H1', false, source), { id: 'Attachments/Bible.epub', page: 2, highlight: 'H1' });
  assert.equal(pdfLink('A Book.pdf', true, source).id, 'A Book.pdf');
  assert.equal(pdfLink('https://example.com/A.pdf', false, source), null);
  assert.throws(() => pdfLink('../../Private.pdf', false, source), /leaves the selected vault/);
});

test('wiki PDF matching prefers an explicit path and rejects an ambiguous filename', () => {
  const files = [{ path: 'Media/A Book.pdf' }, { path: 'Research/A Book.pdf' }, { path: 'Media/Unique.pdf' }];
  assert.equal(matchWikiPdf('media/a book.pdf', files), 'Media/A Book.pdf');
  assert.equal(matchWikiPdf('Unique.pdf', files), 'Media/Unique.pdf');
  assert.throws(() => matchWikiPdf('A Book.pdf', files), /More than one PDF/);
});

test('Zotero page links open the Reader at the annotation (Swift ReaderLinks)', () => {
  assert.deepEqual(zoteroReaderLink('zotero://open-pdf/library/items/ATT56789?annotation=ANNO0001&page=42'),
    { library: 'personal', attachment: 'ATT56789', page: 42, highlight: 'ANNO0001' });
  assert.deepEqual(zoteroReaderLink('zotero://open-pdf/groups/12345/items/ATT56789?page=7'),
    { library: '12345', attachment: 'ATT56789', page: 7, highlight: null });
  assert.equal(zoteroReaderLink('zotero://select/library/items/ITEM1234'), null);
  assert.equal(zoteroReaderLink('https://example.com/zotero://open-pdf/library/items/A'), null);
});

test('the link picker lists titles with their folder and writes the shortest link', async () => {
  const { linkPickerItems, linkTitleLookup } = await import('./card-links.js');
  const cards = [
    { id: 'Zettel/1-cumulative vs suspensive sentence.md', title: 'cumulative vs suspensive sentence.' },
    { id: 'Inbox/Faith.md', title: 'Faith' }, { id: 'Research/Faith.md', title: 'Faith (notes)' },
  ];
  const [first, inbox] = linkPickerItems(cards);
  assert.deepEqual([first.label, first.detail, first.destination], ['cumulative vs suspensive sentence.', 'Zettel', '1-cumulative vs suspensive sentence']);
  assert.equal(inbox.destination, 'Inbox/Faith'); // two cards named Faith: the folder tells them apart
  const title = linkTitleLookup();
  assert.equal(title(cards, '1-cumulative vs suspensive sentence'), 'cumulative vs suspensive sentence.');
  assert.equal(title(cards, 'Faith'), null);
  assert.equal(title(cards, 'Research/Faith'), 'Faith (notes)');
});

test('passage IDs remain resolvable after moving a paragraph and never silently resolve ambiguous IDs', async () => {
  const { passageLink } = await import('./card-links.js');
  const result = passageLink(local.id, cards, 'An important fact.', 'nb-abc');
  assert.equal(result.link, '[[Quick/Next Card#^nb-abc]]');
  const { entry, heading } = resolveCardLink(result.link.slice(2,-2), true, source, cards);
  assert.equal(entry, local);
  const marked = 'An important fact.' + result.insert;
  assert.equal(headingLine('Intro\n\n' + marked, heading), 3);
  assert.equal(passageLink(local.id, cards, marked, 'fresh').insert, '');
  assert.throws(() => headingLine(marked + '\n' + marked, heading), /More than one/);
  assert.throws(() => headingLine('~~~\n' + marked + '\n~~~', heading), /not found/);
  assert.throws(() => resolveCardLink('Missing#^nb-abc', true, source, cards), /not found/);
});

test('a link to a picture or another file finds it in the vault', () => {
  assert.equal(fileLink('../Attachments/My%20map.png', false, source), 'Attachments/My map.png');
  assert.equal(fileLink('/Attachments/a.mp3', false, source), 'Attachments/a.mp3');
  for (const other of ['Next%20Card.md', '#Heading', 'https://a.b/c.png', 'Next Card']) assert.equal(fileLink(other, false, source), null);
  assert.throws(() => fileLink('../../out.png', false, source), /leaves/);
});
