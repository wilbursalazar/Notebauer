import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noteDefinition, noteNumbers, notesStart, tidyNotes } from './note-numbers.mjs';

const numbers = text => Object.fromEntries(noteNumbers(text.split('\n')));

test('notes are numbered as they are first cited, whatever they are called', () => {
  assert.deepEqual(numbers('A.[^2] B.[^1] A again.[^2]\n\n[^1]: Locke\n[^2]: Bacon'), { 2: '1', 1: '2' });
  assert.deepEqual(numbers('A.[^cite-1] B.[^1]\n\n[^1]: Locke\n[^cite-1]: Bacon'), { 'cite-1': '1', 1: '2' });
});
test('a note nobody cites comes last, and one cited but never written keeps its name', () => {
  assert.deepEqual(numbers('A.[^b] C.[^missing]\n\n[^a]: One\n[^b]: Two'), { b: '1', a: '2' });
});
test('code does not count as a citation', () => {
  assert.deepEqual(numbers('`x[^b]`\n\n```\n[^b]\n[^a]: no\n```\nA.[^a] B.[^b]\n\n[^a]: One\n[^b]: Two'), { a: '1', b: '2' });
});
test('a note’s own line', () => {
  assert.deepEqual(noteDefinition('[^cite-1]: Bacon'), { label: 'cite-1', length: 11 });
  assert.equal(noteDefinition('See [^1]: x'), null);
});

test('end notes follow the order they are cited, and a removed passage takes its note along', () => {
  const tidy = (text, removed) => { const edit = tidyNotes(text, new Set(removed)); return edit ? text.slice(0, edit.from) + edit.insert + text.slice(edit.to) : text; };
  const text = 'B[^2]\n\nA[^1]\n\n[^1]: One\n    more\n[^2]: Two\n[^3]: Three\n';
  assert.equal(tidy(text), 'B[^2]\n\nA[^1]\n\n[^2]: Two\n[^1]: One\n    more\n[^3]: Three\n');
  assert.equal(tidy(text, ['3']), 'B[^2]\n\nA[^1]\n\n[^2]: Two\n[^1]: One\n    more\n');
  assert.equal(tidy(text, ['2']), tidy(text), 'still cited, so it stays');
  assert.equal(tidy('Gone.\n\n[^1]: One\n', ['1']), 'Gone.\n');
  assert.equal(tidyNotes('A[^1]\n\n[^1]: One\n\nMore writing.\n'), null, 'notes in the middle are left alone');
  assert.equal(tidyNotes('A[^1]\n\n[^1]: One'), null);
  assert.equal(notesStart('No notes'), -1);
  assert.equal(notesStart('\n\n'), -1);
  assert.equal(notesStart('\n[^1]: One'), 1);
});
