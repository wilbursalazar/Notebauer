import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passageCard, passageTitle } from './passage-card.js';

test('a passage from a clipped page is quoted with the page cited and a link back', () => {
  const note = '# Nicaea\n\nSource: [Nicaea](<https://example.org/n>), Example.\n\nThe council met in 325. It had many bishops.\n';
  assert.equal(passageCard('The council met in 325.', note, '[[Nicaea]]'),
    '# The council met in 325\n\n> The council met in 325.[^1]\n\n\n\nFrom [[Nicaea]]\n\n[^1]: [Nicaea](<https://example.org/n>), Example.\n');
});

test('a clipped passage keeps its citation and is not quoted twice', () => {
  const note = '# T\n\n> One line.\n>\n> Another line.[^1]\n\n[^1]: Author, [T](<https://example.org>).\n';
  assert.match(passageCard('> One line.\n>\n> Another line.[^1]', note, '[[T]]'), /^# One line\n\n> One line\.\n>\n> Another line\.\[\^1\]\n[\s\S]*\n\[\^1\]: Author, /);
  assert.match(passageCard('One line.', note, '[[T]]'), /> One line\.\[\^1\]\n[\s\S]*\[\^1\]: Author/);
});

test('only the footnotes the passage uses come along, and an ordinary note adds no source', () => {
  const note = '# N\n\nFirst[^a] and second[^b].\n\n[^a]: Alpha.\n[^b]: Beta.\n';
  const made = passageCard('second[^b]', note, '[[N]]');
  assert.ok(made.includes('[^b]: Beta.') && !made.includes('Alpha'));
  assert.equal(passageCard('plain words', '# N\n\nplain words\n', '[[N]]'), '# plain words\n\n> plain words\n\n\n\nFrom [[N]]\n');
});

test('titles are plain words', () => {
  assert.equal(passageTitle('> **Bold** [link](x) and [[Card|name]][^2], more words follow here and on'), 'Bold link and name, more words follow here…');
  assert.equal(passageTitle('![](a.png)'), 'Passage');
});

test('the writer’s own words become a card unquoted, with their notes', () => {
  const note = '# N\n\nFirst thing is this, and it goes on for more[^a].\n\n[^a]: Alpha.\n';
  assert.equal(passageCard('First thing is this, and it goes on for more[^a].', note, '[[N]]', true),
    '# First thing is this, and it goes on…\n\nFirst thing is this, and it goes on for more[^a].\n\nFrom [[N]]\n\n[^a]: Alpha.\n');
  assert.equal(passageCard('Buy milk', note, '[[N]]', true), '# Buy milk\n\nFrom [[N]]\n');
  assert.equal(passageCard('Two\n- nested', note, '[[N]]', true), '# Two\n\n- nested\n\nFrom [[N]]\n');
  assert.equal(passageCard('## A part\n\nWords.', note, '[[N]]', true), '# A part\n\nWords.\n\nFrom [[N]]\n');
});
