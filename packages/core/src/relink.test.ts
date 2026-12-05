// Ported from tauri/vault-core relink.rs tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkMapping, rewriteLinks } from './relink.ts';
import { folded } from './text.ts';

const map = (pairs: Array<[string, string]>) => new Map(pairs.map(([a, b]) => [folded(a), b]));

test('keeps labels, fragments and embeds', () => {
  const m = map([['Old', 'New']]);
  assert.equal(rewriteLinks('See [[Old]], [[old#Part two|the part]], [[Old|label]], ![[Old]] and [[Old.md]] and [[/Old]].', m),
    'See [[New]], [[New#Part two|the part]], [[New|label]], ![[New]] and [[New]] and [[New]].');
  assert.equal(rewriteLinks('[[Other]] and [[#Heading]]', m), null);
});

test('skips code, escapes and markdown links', () => {
  const m = map([['Old', 'New']]);
  const text = '`[[Old]]` \\[[Old]] [x](a[[Old]]b) ``a [[Old]] b``\n```\n[[Old]]\n```\n    [[Old]]\n\t[[Old]]\n~~~~\n[[Old]]\n~~~\nstill fenced [[Old]]\n~~~~\n[[Old]]';
  const out = rewriteLinks(text, m)!;
  assert.equal(out.split('[[Old]]').length - 1, 9);
  assert.ok(out.endsWith('[[New]]'));
  assert.equal(out.split('[[New]]').length - 1, 1);
});

test('one pass never chains renames', () => {
  assert.equal(rewriteLinks('[[A]] [[B]]', map([['A', 'B'], ['B', 'C']])), '[[B]] [[C]]');
});

test('matches accented names in either form', () => {
  assert.equal(rewriteLinks('[[Éclair]]', map([['Éclair', 'Pastry']])), '[[Pastry]]');
});

test('mapping for unique and ambiguous names', () => {
  const paths = ['Zettel/21 Memory', 'Quick/Note', 'Research/Note', 'Top', 'Quick/Solo'];
  let m = linkMapping(paths, [['Quick/Solo', 'Research/Solo']]);
  assert.equal(m.get(folded('quick/solo')), 'Research/Solo');
  assert.equal(m.get(folded('solo')), undefined);
  m = linkMapping(paths, [['Quick/Solo', 'Quick/Note']]);
  assert.equal(m.get(folded('solo')), 'Quick/Note');
  m = linkMapping(paths, [['Quick/Note', 'Quick/Memo']]);
  assert.equal(m.get(folded('quick/note')), 'Quick/Memo');
  assert.equal(m.get(folded('note')), undefined);
  m = linkMapping(paths, [['Top', 'Quick/Top Renamed']]);
  assert.equal(m.get(folded('top')), 'Top Renamed');
});

test('folder moves rewrite path links', () => {
  const m = linkMapping(['Topics/Logic/Modal', 'Topics/Logic/Syllogism', 'Quick/Modal'],
    [['Topics/Logic/Modal', 'Topics/Reasoning/Modal'], ['Topics/Logic/Syllogism', 'Topics/Reasoning/Syllogism']]);
  assert.equal(rewriteLinks('[[Topics/Logic/Modal#Box|box]] [[Syllogism]] [[Modal]]', m), '[[Topics/Reasoning/Modal#Box|box]] [[Syllogism]] [[Modal]]');
});
