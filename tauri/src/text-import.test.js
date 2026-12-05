import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeTextImport } from './text-import.js';

test('reads a text import without rewriting Markdown or line endings', () => {
  const source = '# Café\r\n\r\n[[Reference]]\r\n\r\n```typst\r\n#example\r\n```\r\n';
  assert.equal(decodeTextImport(new TextEncoder().encode(source)), source);
  assert.equal(decodeTextImport(new TextEncoder().encode('\uFEFF' + source)), source);
});

test('reads UTF-16 files and older Windows text', () => {
  assert.equal(decodeTextImport(Uint8Array.of(0xff, 0xfe, 0xe9, 0)), 'é');
  assert.equal(decodeTextImport(Uint8Array.of(0xfe, 0xff, 0, 0xe9)), 'é');
  assert.equal(decodeTextImport(Uint8Array.of(0x93, 0xe9, 0x94)), '“é”');
});
