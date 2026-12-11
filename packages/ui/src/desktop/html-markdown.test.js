import { test } from 'node:test';
import assert from 'node:assert/strict';
import { htmlToMarkdown } from './html-markdown.js';

// A small DOM-like tree, as DOMParser gives in the app.
const text = value => ({ nodeType: 3, textContent: value });
const el = (name, attrs = {}, ...children) => ({ nodeType: 1, nodeName: name, getAttribute: key => attrs[key] ?? null,
  childNodes: children.map(child => typeof child === 'string' ? text(child) : child),
  get textContent() { return this.childNodes.map(child => child.textContent).join(''); } });

test('an HTML page becomes a Markdown card with its title as the heading', () => {
  const body = el('body', {},
    el('nav', {}, 'Home | About'),
    el('h2', {}, 'Vespers'),
    el('p', {}, 'Sung at ', el('em', {}, 'lamp-lighting'), ', see ', el('a', { href: 'https://example.com/a b' }, 'the rubric'), '.'),
    el('script', {}, 'alert(1)'),
    el('ul', {}, el('li', {}, 'Psalms', el('ul', {}, el('li', {}, '141'))), el('li', {}, el('strong', {}, 'Magnificat'))),
    el('blockquote', {}, el('p', {}, 'Let my prayer rise')),
    el('pre', {}, 'code *here*\n'),
    el('p', {}, '2 * 3 = 6'));
  const { title, markdown } = htmlToMarkdown({ title: 'Evening Prayer', body });
  assert.equal(title, 'Evening Prayer');
  assert.equal(markdown, [
    '# Evening Prayer',
    '## Vespers',
    'Sung at *lamp-lighting*, see [the rubric](https://example.com/a%20b).',
    '- Psalms\n  - 141\n- **Magnificat**',
    '> Let my prayer rise',
    '```\ncode *here*\n```',
    '2 \\* 3 = 6',
  ].join('\n\n') + '\n');
});

test('without a <title>, the first heading names the card and is not repeated', () => {
  const { title, markdown } = htmlToMarkdown({ title: '', body: el('body', {}, el('h1', {}, 'Notes'), el('p', {}, 'One')) });
  assert.equal(title, 'Notes');
  assert.equal(markdown, '# Notes\n\nOne\n');
});
