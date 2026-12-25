import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alreadyQuoted, excerpt, writingNear } from './quote-card.js';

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
test('a passage already in the writing is known', () => {
  assert.equal(alreadyQuoted(card, '# Essay\n\n> There is no such thing as voluntary attention sustained for long.[^3]\n\nComing back is the skill, café or no café.\n'), true);
  assert.equal(alreadyQuoted(card, '# Essay\n\nNothing yet.'), false);
});
test('what is being written: this paragraph and its heading', () => {
  assert.equal(writingNear('# On Drifting\n\nFirst part.\n\nA reader drifts, as James says ', 60).trim().replace(/\s+/g, ' '), 'On Drifting A reader drifts, as James says');
});
