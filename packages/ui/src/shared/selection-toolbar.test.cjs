const assert = require('node:assert/strict');
const { test } = require('node:test');

test('selection toolbar retains user ordering, visibility and defaults for new controls', async () => {
  const { readSelectionToolbar, selectionToolbarItems } = await import('./selection-toolbar.mjs');
  const original = readSelectionToolbar({ getItem: () => null });
  const stored = [
    { title: 'Italic', visible: true },
    { title: 'Bold', visible: false },
    { title: 'Italic', visible: false },
    { title: 'Unknown', visible: true },
  ];
  const ordered = readSelectionToolbar({ getItem: () => JSON.stringify(stored) });
  assert.deepEqual(ordered.slice(0, 2), stored.slice(0, 2));
  assert.equal(ordered.length, selectionToolbarItems.size);
  assert.ok(ordered.find(item => item.title === 'Zotero source').visible);
  assert.deepEqual(readSelectionToolbar({ getItem: () => '{' }), original);
  const before = original.filter(item => item.title !== 'Card');
  assert.deepEqual(readSelectionToolbar({ getItem: () => JSON.stringify(before) }), original);
});
