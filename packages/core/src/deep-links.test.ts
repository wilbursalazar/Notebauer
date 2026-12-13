import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardDeepLink, missedCardLinkMessage, parseCardDeepLink, resolveCardDeepLink } from './deep-links.ts';

const cards = [
  { id: 'History/Nicaea 325.md', uid: 'k3m9pqr2' },
  { id: 'History/Arius.md', uid: null },
  { id: 'Café & Co/Ünïcode (draft).md', uid: 'zz77aa' },
];

test('a card link carries the uid, the path and the vault, and reads back', () => {
  const link = cardDeepLink(cards[0], 'Notebauer_Vault');
  assert.equal(link, 'notebauer://card/k3m9pqr2?path=History%2FNicaea%20325.md&vault=Notebauer_Vault');
  assert.deepEqual(parseCardDeepLink(link!), { uid: 'k3m9pqr2', path: 'History/Nicaea 325.md', vault: 'Notebauer_Vault' });
});

test('a card without a uid links by path; odd names survive the round trip', () => {
  const plain = parseCardDeepLink(cardDeepLink(cards[1])!);
  assert.deepEqual(plain, { uid: null, path: 'History/Arius.md', vault: null });
  const odd = parseCardDeepLink(cardDeepLink(cards[2], 'My Vault')!);
  assert.equal(odd?.path, 'Café & Co/Ünïcode (draft).md');
  assert.equal(odd?.vault, 'My Vault');
});

test('the uid finds a renamed or moved card; path-only links still work', () => {
  const moved = [{ id: 'Councils/Nicaea.md', uid: 'k3m9pqr2' }, ...cards.slice(1)];
  assert.equal(resolveCardDeepLink({ uid: 'k3m9pqr2', path: 'History/Nicaea 325.md', vault: null }, moved)?.id, 'Councils/Nicaea.md');
  assert.equal(resolveCardDeepLink({ uid: null, path: 'History/Arius', vault: null }, cards)?.id, 'History/Arius.md');
  assert.equal(resolveCardDeepLink({ uid: null, path: 'history/arius.md', vault: null }, cards)?.id, 'History/Arius.md');
});

test('a missing uid never redirects to a replacement at the old path', () => {
  for (const card of cards) {
    assert.equal(resolveCardDeepLink({ uid: 'gone00', path: card.id, vault: null }, cards), null);
  }
  assert.equal(resolveCardDeepLink({ uid: 'gone00', path: null, vault: null }, cards), null);
});

test('other links and unsafe paths are refused', () => {
  for (const value of ['https://notebauer.com', 'notebauer://app/index.html', 'notebauer://card', 'notebauer://card/a/b',
    'notebauer://card?path=../secret.md', 'notebauer://card/bad%20uid', 'not a url', 'zotero://select/items/1']) {
    assert.equal(parseCardDeepLink(value), null, value);
  }
  assert.equal(cardDeepLink({ id: '/Users/me/outside.md', uid: null }), null);
  assert.deepEqual(parseCardDeepLink('NOTEBAUER://Card/k3m9pqr2'), { uid: 'k3m9pqr2', path: null, vault: null });
});

test('a miss says which vault the link is for', () => {
  assert.match(missedCardLinkMessage({ uid: 'x', path: 'A/B.md', vault: 'Other' }, 'Mine'), /“B” in the vault “Other”/);
  assert.match(missedCardLinkMessage({ uid: 'x', path: 'A/B.md', vault: 'Mine' }, 'Mine'), /Couldn't find “B”/);
});

test('a different named vault cannot capture a link by path or uid', () => {
  for (const card of cards) {
    const target = parseCardDeepLink(cardDeepLink(card, 'Research')!)!;
    assert.equal(resolveCardDeepLink(target, cards, 'Other'), null);
    assert.equal(resolveCardDeepLink(target, cards, 'Research'), card);
  }
});
