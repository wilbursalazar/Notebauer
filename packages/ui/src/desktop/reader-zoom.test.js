import test from 'node:test';
import assert from 'node:assert/strict';
import { pinchedZoom, scrollFor, wordAt } from './reader-zoom.js';

test('a pinch zooms from the size drawn, up to 400%', () => {
  assert.equal(pinchedZoom(0.6, 2, 0.6), '90');
  assert.equal(pinchedZoom(4, 3, 0.6), '400');
});
test('pinching a page together stops at Fit Width', () => {
  assert.equal(pinchedZoom(1.2, 0.3, 0.6), 'width');
  assert.equal(pinchedZoom(0.6, 1.01, 0.6), 'width');
});
test('the point under the fingers stays there', () => {
  assert.deepEqual(scrollFor({ left: 0, top: 1000, width: 800, height: 1200 }, { x: 0.5, y: 0.25 }, { x: 200, y: 300 }), { left: 200, top: 1000 });
  assert.deepEqual(scrollFor({ left: 12, top: 12, width: 300, height: 400 }, { x: 0, y: 0 }, { x: 200, y: 300 }), { left: 0, top: 0 });
});
test('a held word is the word, without what stands around it', () => {
  const word = (text, offset) => { const found = wordAt(text, offset); return found && text.slice(...found); };
  assert.equal(word('The slip box keeps', 7), 'slip');
  assert.equal(word('“neighbour’s” slip-box.', 4), 'neighbour’s');
  assert.equal(word('“neighbour’s” slip-box.', 20), 'slip-box');
  assert.equal(word('a   b', 2), null);
  assert.equal(word('Übermensch', 3), 'Übermensch');
});
