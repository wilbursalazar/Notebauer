import { test } from 'node:test';
import assert from 'node:assert/strict';
import { swiftJSON } from './swift-json.ts';

test('matches Swift JSONEncoder pretty, sorted output', () => {
  // Captured from JSONEncoder with [.prettyPrinted, .sortedKeys] (macOS 26).
  const swift = '{\n  "pdfs" : {\n    "Attachments\\/Book.pdf" : {\n      "cards" : {\n\n      },\n      "highlights" : [\n\n      ],\n'
    + '      "n" : 1.5,\n      "r" : [\n        [\n          12,\n          20\n        ],\n        [\n          60,\n          8\n        ]\n      ],\n'
    + '      "title" : "a\\/b \\"q\\" é\\u0001",\n      "zero" : 0\n    }\n  }\n}';
  assert.equal(swiftJSON({ pdfs: { 'Attachments/Book.pdf': { zero: 0, title: 'a/b "q" é\u0001', r: [[12, 20], [60, 8]], n: 1.5, highlights: [], cards: {} } } }), swift);
});
