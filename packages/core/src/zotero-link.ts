// The live link with Zotero (packages/zotero-plugin): the plugin adds three addresses to Zotero's own local
// server. Notebauer asks for what was chosen there, answers each event, and sends the cards that cite each
// source so Zotero can list them. Card links are the ordinary notebauer://card links.
import { cardDeepLink } from './deep-links.ts';

export type ZoteroEvent =
  | { id: number; type: 'card'; library: string; attachment: string; annotations: string[]; images: Record<string, string> }
  | { id: number; type: 'cite'; library: string; item: string };
export interface ZoteroLinkCard { title: string; link: string }
export interface ZoteroCardIndex { items: Record<string, ZoteroLinkCard[]>; annotations: Record<string, ZoteroLinkCard> }

/** The plugin's addresses: action → method and path (the main process allows only these). */
export const ZOTERO_LINK = {
  events: { method: 'GET', path: '/notebauer/events' },
  cards: { method: 'POST', path: '/notebauer/cards' },
  result: { method: 'POST', path: '/notebauer/result' },
} as const;

const isKey = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9]{1,32}$/.test(value);
const isLibrary = (value: unknown): value is string => value === 'personal' || (typeof value === 'string' && /^\d+$/.test(value));

/** The plugin's answer, checked; null when it isn't one. Events of a kind this version doesn't know are left out. */
export function readZoteroEvents(text: string): { session: string; hasCards: boolean; events: ZoteroEvent[] } | null {
  let data: any;
  try { data = JSON.parse(text); } catch { return null; }
  if (data?.version !== 1 || typeof data.session !== 'string' || !Array.isArray(data.events)) return null;
  const events: ZoteroEvent[] = [];
  for (const event of data.events) {
    if (!Number.isSafeInteger(event?.id) || !isLibrary(event.library)) continue;
    if (event.type === 'cite' && isKey(event.item)) events.push({ id: event.id, type: 'cite', library: event.library, item: event.item });
    if (event.type === 'card' && isKey(event.attachment) && Array.isArray(event.annotations) && event.annotations.length && event.annotations.every(isKey)) {
      const images = Object.fromEntries(Object.entries(event.images ?? {}).filter(([key, png]) => isKey(key) && typeof png === 'string')) as Record<string, string>;
      events.push({ id: event.id, type: 'card', library: event.library, attachment: event.attachment, annotations: [...new Set<string>(event.annotations)], images });
    }
  }
  return { session: data.session, hasCards: data.cards === true, events };
}

const LINK = /zotero:\/\/(?:select|open-pdf|open)\/(library|groups\/\d+)\/items\/([A-Za-z0-9]{1,32})(\?[^\s)>"\]]*)?/gi;

/** Every Zotero source, file and annotation that cards link to, with those cards. */
export function zoteroCardIndex(cards: readonly { id: string; title: string; uid: string | null }[], texts: ReadonlyMap<string, string>, vault: string | null): ZoteroCardIndex {
  const items: ZoteroCardIndex['items'] = {}, annotations: ZoteroCardIndex['annotations'] = {};
  for (const card of cards) {
    const text = texts.get(card.id);
    if (!text?.includes('zotero://')) continue;
    const link = cardDeepLink(card, vault);
    if (!link) continue;
    const entry = { title: card.title, link };
    const seen = new Set<string>();
    for (const [, scope, key, query] of text.matchAll(LINK)) {
      const item = `${scope.toLowerCase() === 'library' ? 'personal' : scope.slice('groups/'.length)}/${key}`;
      if (!seen.has(item)) { seen.add(item); (items[item] ??= []).push(entry); }
      const annotation = query && /[?&]annotation=([A-Za-z0-9]{1,32})(?:&|$)/.exec(query)?.[1];
      if (annotation) annotations[annotation] ??= entry;
    }
  }
  return { items, annotations };
}
