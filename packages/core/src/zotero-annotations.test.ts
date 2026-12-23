// Ported from Swift's Tests/Reader and Tests/Book (ZoteroAnnotations, HighlightCards.citation for Zotero
// sources), plus the local API service against a stand-in for Zotero.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { annotationItem, highlightsFromItems, ZoteroAnnotations, zoteroHighlightFootnote, firstPage, type ZoteroRequest } from './zotero-annotations.ts';
import type { Highlight } from './reader.ts';

const passage = 'Cards are kept in boxes by project; when it is time to write, the cards for a chapter are pulled and laid out. More words follow here.';
const highlight: Highlight = { id: 'ANNO0001', kind: 'text', pageIndex: 47, pageLabel: '42', text: passage,
  rects: [[[72, 500], [400, 12]]], color: '#ffd400', created: '', note: '' };
const source = { key: 'ITEM1234', library: 'personal', attachment: 'ATT56789', cite: 'Lim, *The Notecard System*' };

test('the footnote links the page to the highlight itself (Swift Tests/Reader)', () => {
  const footnote = zoteroHighlightFootnote(source, highlight);
  assert.equal(footnote, '[Lim, *The Notecard System*](zotero://select/library/items/ITEM1234), [42](zotero://open-pdf/library/items/ATT56789?annotation=ANNO0001&page=42).');
  // Author-date and Chicago quotation styles, groups, and a page that isn't a number.
  assert.equal(zoteroHighlightFootnote({ ...source, cite: '(Lim, n.d.)', library: '7' }, highlight),
    '([Lim, n.d.](zotero://select/groups/7/items/ITEM1234), [42](zotero://open-pdf/groups/7/items/ATT56789?annotation=ANNO0001&page=42)).');
  assert.equal(zoteroHighlightFootnote({ ...source, cite: 'Lim, “Cards.”' }, highlight).startsWith('[Lim, “Cards,”](zotero://select/library/items/ITEM1234) [42]('), true);
  assert.deepEqual([firstPage('pp. 42–45'), firstPage('xii'), firstPage('“Chapter”')], ['42', 'xii', null]);
});

test('a book heading links to the highlight too (Swift Tests/Book)', () => {
  const book = { key: 'ITEM', library: 'personal', attachment: 'EPUB1234', cite: 'Hahn and Mitch, *Ignatius Catholic Study Bible*' };
  assert.ok(zoteroHighlightFootnote(book, { id: 'ANNO9999', pageLabel: '“Commentary on Matthew”' })
    .includes('[“Commentary on Matthew”](zotero://open-pdf/library/items/EPUB1234?annotation=ANNO9999)'));
});

test('a highlight without a page still links to its passage; a saved web page opens in Zotero', () => {
  assert.ok(zoteroHighlightFootnote(source, { id: 'ANNO9999', pageLabel: '' })
    .endsWith('(zotero://select/library/items/ITEM1234), [passage](zotero://open-pdf/library/items/ATT56789?annotation=ANNO9999).'));
  const [web] = highlightsFromItems([{ data: { key: 'WEBANNO1', itemType: 'annotation', annotationType: 'highlight', annotationText: 'A slip outlives the book.',
    annotationPosition: '{"type":"CssSelector","value":"p:first-of-type"}' } }]);
  assert.deepEqual([web.text, web.pageLabel, web.web], ['A slip outlives the book.', '', true]);
  assert.ok(zoteroHighlightFootnote(source, web).endsWith(', [passage](zotero://open/library/items/ATT56789?annotation=WEBANNO1).'));
});

test('annotation JSON both ways, PDF text and figures (Swift Tests/Reader)', () => {
  const item = annotationItem(highlight, 'ATT56789', 792);
  assert.equal(item.itemType, 'annotation');
  assert.equal(item.parentItem, 'ATT56789');
  assert.equal(item.annotationType, 'highlight');
  assert.equal(item.annotationText, passage);
  assert.equal(item.annotationPageLabel, '42');
  assert.equal(item.annotationSortIndex, '00047|000000|00280');
  const back = highlightsFromItems([{ data: { ...item, key: 'ANNO0001' } }]);
  assert.equal(back.length, 1);
  assert.deepEqual([back[0].id, back[0].pageIndex, back[0].pageLabel], ['ANNO0001', 47, '42']);
  assert.ok(Math.abs(back[0].rects[0][0][0] - 72) < 0.01 && Math.abs(back[0].rects[0][1][0] - 400) < 0.01);
  const figure: Highlight = { ...highlight, id: 'ANNO0002', kind: 'area', text: '', rects: [[[0, 0], [10, 10]]] };
  const area = annotationItem(figure, 'ATT56789', 792);
  assert.equal(area.annotationType, 'image');
  assert.equal(area.annotationText, undefined);
});

test('EPUB annotations: a CFI position and the chapter sort index, both ways (Swift Tests/Book)', () => {
  const mark: Highlight = { id: '', kind: 'text', pageIndex: 3, pageLabel: '“Commentary on Matthew”', text: 'Christ', rects: [],
    color: '#2ea8e5', note: 'Messiah', created: '', cfi: 'epubcfi(/6/8!/4/2,/1:0,/1:6)' };
  const item = annotationItem(mark, 'EPUB1234', 0, 1234);
  assert.equal(item.annotationSortIndex, '00003|00001234');
  assert.equal(item.annotationComment, 'Messiah');
  assert.equal(item.annotationPageLabel, '', "a heading isn't a page label in Zotero");
  assert.ok(item.annotationPosition.includes('FragmentSelector'));
  const back = highlightsFromItems([{ data: { ...item, key: 'ANNO9999' } }]);
  assert.equal(back.length, 1);
  assert.deepEqual([back[0].cfi, back[0].pageIndex, back[0].note, back[0].rects.length], ['epubcfi(/6/8!/4/2,/1:0,/1:6)', 3, 'Messiah', 0]);
});

test('the local API: list, permission asked once and kept for Always Allow, create, update against the version, delete', async () => {
  const requests: ZoteroRequest[] = [];
  let stored: string | null = null;
  const zotero = new ZoteroAnnotations(async request => {
    requests.push(request);
    if (request.path === 'users/0/items/ATT56789/children?itemType=annotation') return { status: 200, text: JSON.stringify([{ data: { ...annotationItem(highlight, 'ATT56789', 792), key: 'ANNO0001' } }]), headers: { 'zotero-server-id': 'SERVER' } };
    if (request.path === 'local/authorize') return { status: 200, text: JSON.stringify({ key: 'LOCALKEY', remember: true }), headers: {} };
    if (request.method === 'POST') return { status: 200, text: JSON.stringify({ successful: { 0: { key: 'NEWKEY01' } } }), headers: {} };
    if (request.method === 'GET') return { status: 200, text: JSON.stringify({ version: 12 }), headers: {} };
    return { status: 204, text: '', headers: {} };
  }, { get: async () => stored, set: async key => { stored = key; } });
  const { highlights, serverId } = await zotero.list('ATT56789', 'personal');
  assert.deepEqual([highlights.length, serverId], [1, 'SERVER']);
  assert.equal(await zotero.create(annotationItem(highlight, 'ATT56789', 792), 'personal', 'SERVER'), 'NEWKEY01');
  assert.equal(stored, 'LOCALKEY');
  const post = requests.find(request => request.method === 'POST' && request.path === 'users/0/items')!;
  assert.deepEqual([post.headers!['Zotero-API-Key'], post.headers!['Zotero-Server-ID']], ['LOCALKEY', 'SERVER']);
  await zotero.update('NEWKEY01', { annotationComment: 'Mine' }, 'personal', 'SERVER');
  const patch = requests.find(request => request.method === 'PATCH')!;
  assert.deepEqual([patch.path, patch.headers!['If-Unmodified-Since-Version'], patch.body], ['users/0/items/NEWKEY01', '12', '{"annotationComment":"Mine"}']);
  await zotero.remove('NEWKEY01', null, 'personal', 'SERVER');
  assert.equal(requests.filter(request => request.path === 'local/authorize').length, 1, 'asked once');
});

test('refusals: not running, denied, a key Zotero no longer accepts', async () => {
  const down = new ZoteroAnnotations(async () => { throw new Error('ECONNREFUSED'); }, { get: async () => null, set: async () => {} });
  await assert.rejects(down.list('ATT1', 'personal'), /isn't running/);
  const denied = new ZoteroAnnotations(async () => ({ status: 403, text: '', headers: {} }), { get: async () => null, set: async () => {} });
  await assert.rejects(denied.create({}, 'personal', 'S'), /didn't allow/);
  let stored: string | null = 'OLD';
  let posts = 0;
  const expired = new ZoteroAnnotations(async request => {
    if (request.path === 'local/authorize') return { status: 200, text: JSON.stringify({ key: 'ONCE', remember: false }), headers: {} };
    posts++;
    return request.headers?.['Zotero-API-Key'] === 'OLD' ? { status: 401, text: '', headers: {} } : { status: 200, text: JSON.stringify({ success: { 0: 'KEY2' } }), headers: {} };
  }, { get: async () => stored, set: async key => { stored = key; } });
  assert.equal(await expired.create({}, 'personal', 'S'), 'KEY2');
  assert.deepEqual([posts, stored], [2, null], 'asked again; an Allow-once key is not kept');
  await assert.rejects(down.list('../x', 'personal').catch(error => { throw error; }), /Invalid Zotero item|isn't running/);
});
