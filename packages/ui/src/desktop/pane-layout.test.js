import assert from 'node:assert/strict';
import test from 'node:test';
import { paneLayout, resizePanes } from './pane-layout.js';

const ids = ['primary', 'beside-1', 'beside-2'];

test('narrow layouts keep the nearest panes open with a right-side tiebreak', () => {
  assert.deepEqual(paneLayout(ids, 454, 'beside-1', {}), [
    { width: 30, folded: true }, { width: 200, folded: false }, { width: 200, folded: false },
  ]);
  assert.deepEqual(paneLayout(ids, 454, 'primary', {}).map(pane => pane.folded), [false, false, true]);
});

test('resizing adjusts the adjacent panes and respects the minimum widths', () => {
  const equal = paneLayout(ids, 924, 'primary', {});
  assert.deepEqual(equal.map(pane => pane.width), [300, 300, 300]);
  const weights = resizePanes({}, ids, equal, 1, 150);
  assert.deepEqual(paneLayout(ids, 924, 'primary', weights).map(pane => pane.width), [300, 400, 200]);
});
