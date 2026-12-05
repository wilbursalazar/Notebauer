// Ported from src-tauri external_links.rs tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { externalUrl } from './external-links.ts';

test('desktop links only open web and supported Zotero URLs', () => {
  assert.equal(externalUrl('  https://example.com/a%20b?q=a%26b  '), 'https://example.com/a%20b?q=a%26b');
  assert.ok(externalUrl('zotero://open-pdf/library/items/TEST?page=4'));
  assert.ok(externalUrl('zotero://select/library/items/TEST'));
  for (const link of ['zotero://debug/', 'file:///tmp/info.txt', 'javascript:alert(1)', 'https://exa\nmple.com']) {
    assert.throws(() => externalUrl(link), undefined, link);
  }
});
