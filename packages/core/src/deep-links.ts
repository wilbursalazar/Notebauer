// Deep links: notebauer://card/<uid>?path=<vault path>&vault=<vault name> opens a card from any
// other app (a browser, Mail, a task manager, another note app). The uid (the card's permanent
// `uid:` field) finds the card after it is renamed or moved; the path is the fallback for cards
// without one (made outside notebauer). A named vault must match the open vault.

export interface CardLinkTarget {
  uid: string | null;
  path: string | null;
  vault: string | null;
}

interface Linkable { id: string; uid: string | null }

const UID = /^[A-Za-z0-9_-]{1,64}$/;

/** The deep link for a card, or null for one outside the vault (an external card). */
export function cardDeepLink(card: Linkable, vault?: string | null): string | null {
  if (!card.id || card.id.startsWith('/') || card.id.split('/').includes('..')) return null;
  const uid = card.uid && UID.test(card.uid.trim()) ? card.uid.trim() : null;
  const query = new URLSearchParams({ path: card.id });
  if (vault) query.set('vault', vault);
  return `notebauer://card${uid ? `/${uid}` : ''}?${query.toString().replaceAll('+', '%20')}`;
}

/** Reads a deep link; null for anything that is not a notebauer card link. */
export function parseCardDeepLink(value: string): CardLinkTarget | null {
  let url: URL;
  try { url = new URL(String(value).trim()); } catch { return null; }
  if (url.protocol !== 'notebauer:') return null;
  // A standard scheme gives host "card"; without the privileged registration it is all pathname.
  const rest = url.host ? `${url.host}${url.pathname}` : url.pathname.replace(/^\/+/, '');
  const [kind, uidPart = '', ...extra] = rest.split('/');
  if (kind.toLowerCase() !== 'card' || extra.some(Boolean)) return null;
  let uid: string | null = null;
  try { uid = decodeURIComponent(uidPart) || null; } catch { return null; }
  if (uid && !UID.test(uid)) return null;
  const path = url.searchParams.get('path')?.replace(/^\/+/, '') || null;
  if (path && path.split('/').includes('..')) return null;
  if (!uid && !path) return null;
  return { uid, path, vault: url.searchParams.get('vault') || null };
}

/** The card a link points to: by uid if supplied, otherwise by path (with or without “.md”). */
export function resolveCardDeepLink<T extends Linkable>(target: CardLinkTarget, cards: readonly T[], vault: string | null = null): T | null {
  if (target.vault && target.vault.normalize('NFC') !== vault?.normalize('NFC')) return null;
  if (target.uid) return cards.find(card => card.uid?.trim() === target.uid) ?? null;
  if (target.path) {
    const want = target.path.normalize('NFC');
    const bare = want.replace(/\.md$/i, '');
    const lower = bare.toLowerCase();
    return cards.find(card => card.id.normalize('NFC') === want)
      ?? cards.find(card => card.id.normalize('NFC').replace(/\.md$/i, '') === bare)
      ?? cards.find(card => card.id.normalize('NFC').replace(/\.md$/i, '').toLowerCase() === lower)
      ?? null;
  }
  return null;
}

/** What to say when a link finds nothing in the open vault. */
export function missedCardLinkMessage(target: CardLinkTarget, vault: string | null): string {
  const name = target.path?.split('/').at(-1)?.replace(/\.md$/i, '');
  if (target.vault && target.vault.normalize('NFC') !== vault?.normalize('NFC')) {
    return `That link is for ${name ? `“${name}” in ` : 'a card in '}the vault “${target.vault}”, which isn't open.`;
  }
  return name ? `Couldn't find “${name}” in this vault. It may have been deleted.` : "Couldn't find that card in this vault.";
}
