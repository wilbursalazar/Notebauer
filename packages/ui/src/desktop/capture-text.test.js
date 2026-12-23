import test from 'node:test';
import assert from 'node:assert/strict';
import { captureMarkdown } from './capture-text.js';

const clip = { direct: true, selection: true, title: 'A [city]', source: 'https://example.org/a', author: 'Ada Writer', site: '', published: '2020-05-11' };

test('a passage from the clipper is quoted, keeps its Markdown and cites its page', () => {
  assert.equal(captureMarkdown({ title: 'A [city]', text: 'On **11 May**.\n\n- One', clip }),
    '# A [city]\n\n> On **11 May**.\n>\n> - One[^1]\n\n[^1]: Ada Writer, [A \\[city\\]](<https://example.org/a>), 2020-05-11.\n');
});

test('its citation keeps clear of the page’s own footnotes', () => {
  assert.match(captureMarkdown({ title: 'T', text: 'Said[^1] so[^2].', clip }), /so\[\^2\]\.\[\^3\]\n\n\[\^3\]: Ada/);
});

test('a whole page names its source first, and can’t carry a card’s hidden notes', () => {
  const text = captureMarkdown({ title: 'T', text: '## Why\n\n<!-- cardify:debate=aff -->', clip: { ...clip, selection: false } });
  assert.match(text, /^# T\n\nSource: Ada Writer, .*\n\n## Why/);
  assert.ok(!text.includes('<!--'));
});
