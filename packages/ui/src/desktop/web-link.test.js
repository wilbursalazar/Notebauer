import { test } from 'node:test';
import assert from 'node:assert/strict';
import { webLink } from './web-link.js';

test('a web link takes the chosen words, or the site when there are none', () => {
  assert.equal(webLink('https://example.com/a', 'these words'), '[these words](<https://example.com/a>)');
  assert.equal(webLink(' example.com '), '[example.com](<https://example.com/>)');
  assert.equal(webLink('example.com', 'a [b]'), '[a \\[b\\]](<https://example.com/>)');
});

test('what is not a web address makes no link', () => {
  for (const typed of ['', '  ', 'two words', 'javascript:alert(1)', 'file:///etc/hosts']) assert.equal(webLink(typed, 'x'), null);
});
