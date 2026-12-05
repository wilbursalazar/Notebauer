const assert = require('node:assert/strict');
const { test } = require('node:test');
const { body, index, markdown, references, connections } = require('./card-format.cjs');

const parse = markdown(require('markdown-it'), require('markdown-it-footnote'));
const resolve = index(['A/Source.md', 'A/Other.MD', 'B/Duplicate.md', 'A/Duplicate.md', 'B/With spaces.md'].map(id => ({ id })));

test('follows native wiki aliases, Markdown paths, and heading links', () => {
  assert.deepEqual(resolve('A/Other#Heading', true, 'A/Source.md'), { id: 'A/Other.MD', fragment: 'Heading' });
  assert.deepEqual(resolve('../B/With%20spaces.md#Heading', false, 'A/Source.md'), { id: 'B/With spaces.md', fragment: 'Heading' });
  assert.deepEqual(resolve('#Heading', true, 'A/Source.md'), { id: 'A/Source.md', fragment: 'Heading' });
  assert.throws(() => resolve('Duplicate', true, 'A/Source.md'), /More than one/);
  assert.throws(() => resolve('../../Outside.md', false, 'A/Source.md'), /leaves/);
});

test('reuses unchanged links and resolves them again when card paths change', () => {
  const source = { id: 'Source.md', text: '[[Idea]]' };
  const idea = { id: 'A/Idea.md', text: '# Idea' };
  const initial = connections(parse, [source, idea]);
  assert.deepEqual(initial.incoming.get(idea.id), [source.id]);
  const edited = connections(parse, [source, { ...idea, text: '# Edited' }], initial);
  assert.equal(edited.entries.get(source.id).outgoing, initial.entries.get(source.id).outgoing);
  const ambiguous = connections(parse, [source, idea, { ...idea, id: 'B/Idea.md' }], edited);
  assert.equal(ambiguous.incoming.has(idea.id), false);
  assert.equal(ambiguous.entries.get(source.id).targets, initial.entries.get(source.id).targets);
});

test('renders footnotes and links without interpreting vault HTML or fenced wiki syntax', () => {
  const text = '\uFEFF---\r\nsummary: |\r\n  ---\r\n---\r\n# Heading\r\n[[A/Other#Heading|Alias]] and [Note](../B/With%20spaces.md).[^1]\r\n\r\n`[[A/Duplicate]]`\r\n\r\n```\r\n[[B/Duplicate]]\r\n```\r\n\r\n[^1]: Reference\r\n\r\n<script>alert(1)</script>';
  const html = parse.render(body(text));
  assert.match(html, /data-wiki="A\/Other#Heading">Alias/);
  assert.match(html, /class="footnotes"/);
  assert.doesNotMatch(html, /<script>/);
  assert.deepEqual([...references(parse, text, 'A/Source.md', resolve)], ['A/Other.MD', 'B/With spaces.md']);
});
