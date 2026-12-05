import test from 'node:test';
import assert from 'node:assert/strict';
import { COLLAPSE_SLACK, shouldCollapse } from './pane-drag.js';

test('a pane closes only when dragged well past its minimum', () => {
  assert.equal(shouldCollapse(180, 180), false);
  assert.equal(shouldCollapse(180 - COLLAPSE_SLACK, 180), false);
  assert.equal(shouldCollapse(180 - COLLAPSE_SLACK - 1, 180), true);
  assert.equal(shouldCollapse(-40, 150), true);
  assert.equal(shouldCollapse(NaN, 150), false);
});
