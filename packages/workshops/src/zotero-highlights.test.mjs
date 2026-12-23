import test from 'node:test';
import assert from 'node:assert/strict';
import { prepare, compose } from './zotero-highlights.js';
import { researchCitations } from '../../ui/src/desktop/zotero-citations.js';
import { zoteroReaderLink } from '../../ui/src/desktop/card-links.js';

const source = { library:'personal', key:'BOOK1234', attachment:'FILE1234', cite:'Eco, *Writing*' };
const mark = (key, pageIndex, label, overrides = {}) => ({data:{key, itemType:'annotation', parentItem:source.attachment,
  annotationType:'highlight', annotationText:'Quoted [text](bad)', annotationComment:'My thought', tags:[{tag:'ethics'}],
  annotationPosition:JSON.stringify({ pageIndex }), annotationPageLabel:label, ...overrides}});
const input = [mark('LATER',12,'3'),mark('EARLY',4,'xiv'),mark('LATER',12,'3')];

test('different printed and physical pages, stable order and exact annotation links', () => {
  const rows = prepare(input,source,'');
  assert.deepEqual(rows.map(r=>r.id),['EARLY','LATER']);
  const text = compose(rows,source,{comments:true,tags:true});
  assert.match(text,/\[xiv\]\(zotero:\/\/open\/library\/items\/FILE1234\?page=5&annotation=EARLY\)/);
  assert.ok(text.includes('My thought') && text.includes('ethics') && !text.includes('[text](bad)'));
  assert.equal(prepare(input,source,text).filter(row=>!row.imported).length,0);
  assert.equal(prepare(input,{...source,library:'22'},text).filter(row=>row.imported).length,0);
});
test('same-page annotations, group Reader links and native citations', () => {
  const group = {...source, library:'123'};
  const rows = prepare([mark('FIRST',41,'12'),mark('SECOND',41,'12')],group,'');
  const text = compose(rows.slice(0,1),group,{reader:true});
  assert.deepEqual(zoteroReaderLink(text.match(/zotero:\/\/open-pdf[^)]+/)[0]),{library:'123',attachment:'FILE1234',page:12,highlight:'FIRST'});
  assert.deepEqual(prepare([mark('FIRST',41,'12'),mark('SECOND',41,'12')],group,text).map(r=>r.imported),[true,false]);
  assert.ok(!text.includes('My thought'));
  assert.equal(researchCitations(text)[0].key,group.key);
});
test('skip deleted, unrelated, empty and non-text annotations, keep EPUB and underline', () => {
  const rows = prepare([mark('GONE',0,'1',{deleted:1}),mark('OTHER',0,'1',{parentItem:'OTHER'}),mark('BAD',1,'2',{annotationText:''}),
    mark('IMAGE',2,'3',{annotationType:'image'}),mark('EPUB',0,'',{annotationType:'underline',annotationPosition:'{"type":"FragmentSelector","value":"epubcfi(/6/2)" }'})],source,'');
  assert.deepEqual(rows.map(r=>r.id),['EPUB']);
  assert.ok(compose(rows,source,{}).includes('FILE1234?annotation=EPUB'));
});
test('a passage that opens like a list item stays a quotation', () => {
  const quote = annotationText => compose(prepare([mark('ONE',0,'1',{annotationText})],source,''),source,{}).split('\n')[0];
  assert.equal(quote('1. First, the plan'), '> 1\\. First, the plan');
  assert.equal(quote('- a dash'), '> \\- a dash');
  assert.equal(quote('1984 was a year'), '> 1984 was a year');
});
