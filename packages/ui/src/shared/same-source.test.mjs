import assert from 'node:assert/strict';
import test from 'node:test';
import { typedCitation, typedSource } from './same-source.mjs';

test('a Source: line loses its page and keeps everything else', () => {
  const card = '---\ncard_id: "21/3"\n---\n# Restless heart\n\nOur heart is restless…\n\nSource: Augustine, *Confessions*, trans. Henry Chadwick (Oxford, 1991), p. 3.\n';
  const source = typedSource(card);
  assert.deepEqual(source, { typed: true, form: 'line', base: 'Augustine, *Confessions*, trans. Henry Chadwick (Oxford, 1991)',
    pagePrefix: 'p. ', label: 'Augustine, Confessions, trans. Henry Chadwick (Oxford, 1991)', link: null });
  assert.equal(typedCitation(source, '201'), 'Augustine, *Confessions*, trans. Henry Chadwick (Oxford, 1991), p. 201.');
  assert.equal(typedCitation(source, 'pp. 201–3.'), 'Augustine, *Confessions*, trans. Henry Chadwick (Oxford, 1991), pp. 201–3.');
  assert.equal(typedCitation(source, 'Book X, ch. 27'), 'Augustine, *Confessions*, trans. Henry Chadwick (Oxford, 1991), Book X, ch. 27.');
  assert.equal(typedCitation(source, ''), 'Augustine, *Confessions*, trans. Henry Chadwick (Oxford, 1991).');
});

test('a bare page number stays bare when the card wrote it bare; a source with no page is kept whole', () => {
  const bare = typedSource('# A\n\nText[^1]\n\n[^1]: Archer, *Quotations*, 25-32\n');
  assert.equal(bare.form, 'footnote');
  assert.equal(typedCitation(bare, '40'), 'Archer, *Quotations*, 40.');
  const whole = typedSource('# B\n\nSource: Newman, *Apologia pro Vita Sua*.\n');
  assert.equal(whole.base, 'Newman, *Apologia pro Vita Sua*');
  assert.equal(typedCitation(whole, '12'), 'Newman, *Apologia pro Vita Sua*, p. 12.');
});

test('notes, card links, Zotero items and empty Source lines are not typed sources', () => {
  assert.equal(typedSource('# Idea\n\nJust a thought.[^1]\n\n[^1]: my own aside\n'), null);
  assert.equal(typedSource('# Note\n\nText[^a]\n\n[^a]: See [[21/4]] for *more*.\n'), null);
  assert.equal(typedSource('# Z\n\nText[^1]\n\n[^1]: ([Chadwick 1991](zotero://select/library/items/ABCD1234)), 152.\n'), null);
  assert.equal(typedSource('# Empty\n\nSource: \n'), null);
});

import { formatSource, sourceCardMarkdown, sourceCardTitle } from './same-source.mjs';

test('a source card is formatted from its fields, Chicago style', () => {
  const fields = { author: 'Augustine', title: 'Confessions', translator: 'Henry Chadwick', place: 'Oxford', publisher: 'Oxford University Press', year: '1991' };
  assert.equal(formatSource(fields), 'Augustine, *Confessions*, trans. Henry Chadwick (Oxford: Oxford University Press, 1991)');
  assert.equal(formatSource({ title: 'The Didache', year: 'c. 100' }), '*The Didache* (c. 100)');
  assert.equal(formatSource({ author: 'Newman', title: 'Apologia', url: 'https://example.org/apologia' }), 'Newman, *Apologia*, https://example.org/apologia');
  assert.equal(formatSource({ author: 'Nobody' }), '');
  assert.equal(sourceCardTitle(fields), 'Augustine — Confessions');
  const card = sourceCardMarkdown(fields);
  assert.equal(card, '# Augustine — Confessions\n\nSource: Augustine, *Confessions*, trans. Henry Chadwick (Oxford: Oxford University Press, 1991).\n\n## Notes\n\n');
  // The card is itself a typed source, so Same Book works from it too.
  assert.equal(typedSource(card).base, 'Augustine, *Confessions*, trans. Henry Chadwick (Oxford: Oxford University Press, 1991)');
});

test('a quote card remembers its source card', () => {
  const quote = '# Late\n\n> Late have I loved you.\n\nSource: Augustine, *Confessions*, p. 201.\nSource card: [[Augustine — Confessions]]\n';
  assert.equal(typedSource(quote).link, '[[Augustine — Confessions]]');
  assert.equal(typedSource('# A\n\nSource: Archer, *Quotations*, 3.\n').link, null);
});

test('an article is quoted and its journal italic', () => {
  assert.equal(formatSource({ author: 'Robert Wilken', title: 'The Spirit of Early Christian Thought', journal: 'First Things', year: '2003', url: 'https://doi.org/10.1/x' }),
    'Robert Wilken, “The Spirit of Early Christian Thought,” *First Things* (2003), https://doi.org/10.1/x');
});
