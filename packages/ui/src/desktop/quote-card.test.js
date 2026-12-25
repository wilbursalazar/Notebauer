import { test } from 'node:test';
import assert from 'node:assert/strict';
import { excerpt, passagesIn, usedCards, writingNear } from './quote-card.js';

const card = '# The mind wanders\n\n## Quotation\n\n> There is no such thing as voluntary attention sustained for long.[^1]\n\n## Response\n\nComing back is the skill, café or no café.\n\n[^1]: William James, *Principles*, 420.\n';
const show = pieces => pieces.map(piece => (piece.hit ? `<${piece.text}>` : piece.text)).join('');

test('the excerpt is the passage, with the words looked for marked', () => {
  assert.equal(show(excerpt(card, 'voluntary attention')), 'There is no such thing as <voluntary attention> sustained for long. Coming back is the skill, café or no café.');
  assert.equal(show(excerpt(card, 'skill sustained')), 'There is no such thing as voluntary attention <sustained> for long. Coming back is the <skill>, café or no café.');
  assert.match(show(excerpt(card, 'CAFE')), /<café> or no <café>/);
  assert.match(show(excerpt(card)), /^There is no such thing/);
});
test('a long card opens where the words are', () => {
  const long = `# Long\n\n${'Filler words go here. '.repeat(60)}The needle is found. ${'More filler. '.repeat(40)}`;
  const seen = show(excerpt(long, 'needle'));
  assert.match(seen, /^… .*<needle>.* …$/);
  assert.ok(seen.length < 215);
});
test('a passage in the writing is known, even trimmed, edited around, or moved', () => {
  const writing = '# Essay\n\nAs James says, “no such thing as voluntary *attention* sustained[^3] for long”, and so on.\n';
  assert.equal(writing.slice(passagesIn(writing)(card)).startsWith('no such thing'), true);
  assert.equal(passagesIn('# Essay\n\nNothing about voluntary attention yet.')(card), -1);
  assert.equal(passagesIn('It said know thyself, twice.')('# Delphi\n\n> Know thyself.\n'), -1, 'two words are no proof');
  assert.ok(passagesIn('So: all is flux.')('# Flux\n\n> All is flux.\n') >= 0);
});
test('citing one card from a book does not use up the others', () => {
  const from = (words, page) => `# T\n\n> ${words}\n\nSource: Umberto Eco, *How to Write a Thesis in Seven Long Parts*, ${page}.\n`;
  const cards = [['a', from('Alpha beta gamma.', 'ch. 4')], ['b', from('Delta epsilon zeta.', 'ch. 5')], ['c', from('One two three.', 'ch. 6')], ['d', from('Four five six.', 'ch. 6')]];
  const writing = '# Essay\n\nEco kept files.[^1] And more.[^2]\n\n[^1]: Umberto Eco, *How to Write a Thesis in Seven Long Parts*, ch. 4.\n[^2]: Umberto Eco, *How to Write a Thesis in Seven Long Parts*, ch. 6.\n';
  assert.deepEqual([...usedCards(cards, writing)], [['a', writing.indexOf('[^1]')]], 'b is from another page, c and d from the same one');
  assert.deepEqual([...usedCards(cards, '')], []);
});
test('what is being written: this paragraph and its heading', () => {
  assert.equal(writingNear('# On Drifting\n\nFirst part.\n\nA reader drifts, as James says ', 60).trim().replace(/\s+/g, ' '), 'On Drifting A reader drifts, as James says');
});
