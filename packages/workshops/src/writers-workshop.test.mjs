import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareBook, compileBook, refreshReferences, revisions } from './writers-workshop.js';

test('publication numbers follow order, ignore code and leave originals alone', () => {
  const a = { id:'a.md', text:'# A<!--nb-target:a-->\nChapter 1<!--nb-ref:a-->' };
  const b = { id:'b.md', text:'# B\nChapter 1<!--nb-ref:a-->\n~~~\nChapter 1<!--nb-ref:z-->\n~~~' };
  const pages = compileBook([b,a], 'Foreword', '');
  assert.ok(pages[1].text.includes('Chapter 2\n~~~\nChapter 1<!--nb-ref:z-->'));
  assert.ok(pages[2].text.endsWith('Chapter 2'));
  assert.ok(a.text.includes('Chapter 1'));
  const copied = a.text + '\n# Copy<!--nb-target:a-->';
  assert.deepEqual(refreshReferences(copied), []);
  assert.throws(() => compileBook([a,a],'',''), /Duplicate/);
  assert.throws(() => compileBook([b],'',''), /unresolved/);
  assert.equal(prepareBook([{id:'x',text:'TK [^missing]'}]).problems.length, 1);
});

test('selective changes preserve metadata, repeated text and exact newlines', () => {
  const raw = '---\nid: 1\n---\nA\nA\nB\nC\nD';
  const other = 'First\nA\nA\nB\nNew\nD';
  const spans = revisions(raw,other);
  assert.equal(spans.filter(s=>s.changed).length,2);
  assert.equal(spans.reduceRight((s,r)=>s.slice(0,r.from)+r.right+s.slice(r.to),raw),'---\nid: 1\n---\n'+other);
  for (const pair of [['','A'],['B',''],['A\n','A'],['A\nB\nC\n','A\nC\n']]) {
    assert.equal(revisions(...pair).map(s=>s.right).join(''),pair[1]);
  }
});

