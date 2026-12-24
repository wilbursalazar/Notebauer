import assert from 'node:assert/strict';
import test from 'node:test';
import { excerptTitle, thoughtPlace, thoughtTitle, thoughtTitleEdit } from './passage-card.ts';
import { cardBody } from './reader.ts';

const quote = 'Some books are to be tasted, others to be swallowed, and some few to be chewed and digested.';
const highlight = { id: 'A', text: quote, pageIndex: 1, pageLabel: '2', note: '' };
const citation = { author: 'Francis Bacon', title: 'The Essays', year: '1625' };
const given = excerptTitle(quote);
const card = (kind: 'quick' | 'research' | 'zettel', note = '') => cardBody('Attachments/B.pdf', { ...highlight, note }, citation, kind, given, null);
const apply = (text: string, edit: { from: number; to: number; insert: string }) => text.slice(0, edit.from) + edit.insert + text.slice(edit.to);

test('a passage names its card up to a pause, not mid-phrase', () => {
  assert.equal(given, 'Some books are to be tasted, others to be swallowed');
  assert.equal(excerptTitle('Smoke passage for the reader.'), 'Smoke passage for the reader');
  assert.equal(excerptTitle('Yes, but a sentence with no other pause anywhere in it goes on and on for a while'), 'Yes, but a sentence with no other pause anywhere in it goes');
});

test('a thought names its card by its first sentence, without its marks', () => {
  assert.equal(thoughtTitle('Reading is for **weighing**, not winning. More follows here.'), 'Reading is for weighing, not winning');
  assert.equal(thoughtTitle('- See [[Zettel/2-Judgment|judgment]] #reading'), 'See judgment');
  assert.equal(thoughtTitle('#reading #bacon'), '');
  assert.equal(thoughtTitle('  \n …'), '');
});

test('the caret goes where the thought goes, and the thought then names the card', () => {
  for (const kind of ['quick', 'research', 'zettel'] as const) {
    const text = card(kind);
    const place = thoughtPlace(text)!;
    const thought = 'Attention is a budget.';
    const typed = text.slice(0, place) + thought + text.slice(place);
    assert.match(typed, /\n\nAttention is a budget\.\n\n/, kind + ': a paragraph of its own');
    assert.ok(typed.indexOf(thought) > typed.indexOf(quote) && typed.indexOf(thought) < typed.indexOf('[^1]: '), kind);
    if (kind === 'research') assert.ok(typed.indexOf(thought) > typed.indexOf('## Response'));
    if (kind === 'zettel') assert.ok(typed.indexOf(thought) < typed.indexOf('## Related cards'));
    assert.equal(thoughtTitleEdit(typed, given, place + 5), null, 'not while it is being typed');
    const named = apply(typed, thoughtTitleEdit(typed, given, null)!);
    assert.ok(named.includes('# Attention is a budget\n'), kind);
    assert.ok(named.endsWith(typed.slice(typed.indexOf(quote))), 'nothing else changes');
    assert.equal(thoughtTitleEdit(named, given, null), null);
    assert.equal(thoughtTitleEdit(text, given, null), null, 'no thought, no new title');
    assert.equal(thoughtTitleEdit(typed.replace(given, 'My own title'), given, null), null, 'a title typed by hand stays');
  }
});

test('with a note the caret goes after it', () => {
  const text = card('research', 'One line.\nAnother.');
  assert.ok(text.slice(0, thoughtPlace(text)!).endsWith('Another.'));
  assert.equal(thoughtPlace('# A card\n\nNo passage.'), null);
});
