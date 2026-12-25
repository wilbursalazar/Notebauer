// The in-memory index of the open vault: search, wiki links and backlinks, and index subjects.
// Kept current card by card as the vault is listed and saved. Port of search.rs and links.rs.
import { parseFlashcard, reviewItems, type ReviewItem } from './flashcards.ts';
import { folded, HEADER, tags } from './text.ts';
import { validNumber } from './text.ts';
import { NOTEBAUER_FOLDER, visible } from './fs.ts';
import { mentions, nearWords, plain, stem, termsOf, wordsIn } from './word-search.ts';
import type { Card } from './vault.ts';
import type { SubjectLink } from './typeset.ts';

export interface WikiLink {
  destination: string;
  label: string;
  anchored: boolean;
  /** Folded path without .md. */
  target: string;
  snippet: string;
}

export interface CardLinks {
  incoming: Array<[string, string]>;
  outgoing: string[];
}

export interface Subject { id: string; links: Array<SubjectLink & { target: string | null }> }

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const INLINE = /\\.|(`+)|(!?)\[\[([^\]\n]+)\]\]/g;

export function wikiLinks(text: string): WikiLink[] {
  if (!text.includes('[[')) return [];
  const body = text.slice(HEADER.exec(text)?.[0].length ?? 0);
  const links: WikiLink[] = [];
  let fence: string | null = null;
  for (const line of body.split(/\r?\n/)) {
    const marker = FENCE.exec(line);
    if (marker) {
      const run = marker[1];
      if (fence !== null) {
        if (run.startsWith(fence) && !line.slice(marker[0].length).trim()) fence = null;
      } else fence = run;
      continue;
    }
    if (fence !== null || line.startsWith('    ') || line.startsWith('\t') || !line.includes('[[')) continue;
    const tokens = [...line.matchAll(INLINE)];
    for (let index = 0; index < tokens.length;) {
      const matched = tokens[index++];
      if (matched[1] !== undefined) {
        const close = tokens.slice(index).findIndex(token => token[1]?.length === matched[1].length);
        if (close >= 0) index += close + 1;
      } else if (matched[3] !== undefined && !matched[2]) {
        const raw = matched[3].replace('\\|', '|');
        const destination = raw.split('|')[0].trim();
        const rawPath = destination.split('#')[0].trim();
        const anchored = rawPath.startsWith('/');
        const path = rawPath.replace(/^\/+/, '');
        let target = folded(path);
        if (target.endsWith('.md')) target = target.slice(0, -3);
        if (!target) continue;
        const pipe = raw.indexOf('|');
        const label = pipe >= 0 ? raw.slice(pipe + 1).trim() : (path.split('/').pop() ?? path).replace(/(\.md)+$/, '');
        links.push({ destination, label, anchored, target, snippet: [...line.trim()].slice(0, 180).join('') });
      }
    }
  }
  return links;
}

/** Resolves link targets to card IDs: by bare name, by vault path, or relative to the source. Ambiguous names resolve to nothing. */
export class LinkIndex {
  private paths = new Map<string, string | null>();
  private names = new Map<string, string | null>();

  constructor(cards: Iterable<[string, string]>) {
    for (const [id, path] of cards) {
      const name = path.split('/').pop() ?? path;
      this.paths.set(path, this.paths.has(path) ? null : id);
      this.names.set(name, this.names.has(name) ? null : id);
    }
  }

  resolve(source: string, link: WikiLink): string | null {
    const { target } = link;
    if (!link.anchored && !target.includes('/')) return this.names.get(target) ?? null;
    if (this.paths.has(target)) return this.paths.get(target) ?? null;
    if (link.anchored || !(target.startsWith('./') || target.startsWith('../'))) return null;
    const path = source.split('/');
    path.pop();
    for (const part of target.split('/')) {
      if (part === '..') { if (!path.length) return null; path.pop(); }
      else if (part === '.') continue;
      else if (part === '') return null;
      else path.push(part);
    }
    return this.paths.get(path.join('/')) ?? null;
  }
}

interface Entry {
  kind: string;
  queryable: boolean;
  path: string;
  title: string;
  /** Path, title and text as a search reads them: no accents, plain quotes. */
  place: string;
  name: string;
  body: string;
  displayTitle: string;
  cardId: string | null;
  number: string | null;
  tags: Set<string>;
  manuscript: boolean;
  indexSubject: boolean;
  links: WikiLink[];
  reviews: ReviewItem[] | null;
  flashcard: boolean;
}

// Words too common to say what a sentence is about (over three letters; shorter ones never count).
const COMMON = new Set(('about above after again against also although always among another because been before being between both '
  + 'cannot could does doing done down during each either enough even ever every from have having here however into itself just less like '
  + 'made make many might more most much must neither never nothing often only other others ought over perhaps quite rather really same says '
  + 'seem shall should since some something still such than that their them themselves then there therefore these they thing things this those '
  + 'though through thus together towards under until upon very well were what when where whether which while whom whose will with within without '
  + 'would your yours').split(' '));

// Finder-like order, as Foundation's localizedStandardCompare.
const standardOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'accent' });

const pathOf = (id: string) => (id.endsWith('.md') ? id.slice(0, -3) : id);

function reviewsOf(card: Card, text: string): ReviewItem[] | null {
  if (card.manuscript || card.external) return null;
  const found = parseFlashcard(card.id, text);
  return found && reviewItems(found);
}

export class SearchIndex {
  private entries = new Map<string, Entry>();
  private linkIndex: LinkIndex | null = null;
  private vocabulary: Set<string> | null = null;

  clear() { this.entries.clear(); this.linkIndex = null; this.vocabulary = null; }

  remove(id: string) {
    if (this.entries.delete(id)) { this.linkIndex = null; this.vocabulary = null; }
  }

  update(card: Card, text: string) {
    const isNew = !this.entries.has(card.id);
    this.vocabulary = null;
    this.entries.set(card.id, {
      kind: card.kind,
      queryable: !card.external && !card.id.startsWith(NOTEBAUER_FOLDER + '/') && card.id.split('/').every(visible),
      path: folded(pathOf(card.id)),
      title: folded(card.title),
      place: plain(pathOf(card.id)),
      name: plain(card.title),
      displayTitle: card.title,
      cardId: card.number ? folded(card.number) : null,
      number: card.number && validNumber(card.number) ? card.number : null,
      body: plain(text),
      tags: new Set(tags(text).map(folded)),
      manuscript: card.manuscript,
      indexSubject: card.index_subject,
      links: wikiLinks(text),
      reviews: reviewsOf(card, text),
      flashcard: Boolean(card.flashcard),
    });
    if (isNew) this.linkIndex = null;
  }

  /** Everything the vault's flashcards ask, without reading their files. */
  reviewItems(): ReviewItem[] { return [...this.entries.values()].flatMap(entry => entry.reviews ?? []); }

  private links(): LinkIndex {
    return this.linkIndex ??= new LinkIndex([...this.entries].map(([id, entry]) => [id, entry.path]));
  }

  /** Page through indexed card metadata without reading card files or returning their bodies. */
  queryCards(input: unknown) {
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
        Object.keys(input).some(key => !['match', 'body', 'folder', 'kind', 'tags', 'offset', 'limit'].includes(key))) {
      throw new Error('Provide a card query with supported filters.');
    }
    const { match = '', body = '', folder = '', kind = '', tags = [], offset = 0, limit = 50 } = input as Record<string, unknown>;
    if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 100 ||
        typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0) throw new Error('Use a nonnegative offset and a limit of 1 to 100.');
    const term = (value: unknown) => {
      if (typeof value !== 'string' || value.length > 512) throw new Error('Query terms must be strings of at most 512 characters.');
      return folded(value.trim());
    };
    if (!Array.isArray(tags) || tags.length > 20) throw new Error('Provide up to 20 tags.');
    const wanted = Array.from(tags, tag => term(tag).replace(/^#/, ''));
    if (wanted.includes('')) throw new Error('Provide nonempty tags.');
    const phrase = plain(term(match)), content = plain(term(body)), type = term(kind);
    const directory = term(folder).replace(/\/+$/, '');
    const cards = [];
    let skipped = 0;
    for (const [path, entry] of this.entries) {
      if (!entry.queryable || (type && entry.kind !== type)) continue;
      if (directory && !entry.path.startsWith(directory + '/')) continue;
      if (phrase && !entry.name.includes(phrase) && !(entry.place + '.md').includes(phrase)) continue;
      if (content && !entry.body.includes(content)) continue;
      if (!wanted.every(tag => entry.tags.has(tag))) continue;
      if (skipped++ < offset) continue;
      if (cards.length === limit) return { cards, hasMore: true };
      cards.push({ path, title: entry.displayTitle, kind: entry.kind, number: entry.number, tags: [...entry.tags] });
    }
    return { cards, hasMore: false };
  }

  /** Cards matching every #tag and filter, and holding every remaining word: the best first (`ranked`), or by ID
   * when there are only filters. A search with no match tries again with the nearest words. */
  find(query: string, manuscripts: boolean | null): { ids: string[]; ranked: boolean } {
    const wanted: string[] = [];
    const filters: Array<(entry: Entry) => boolean> = [];
    // A quoted phrase is stepped over, so "#not a tag" inside one stays words.
    const words = query.replace(/((?:^|\s)["\u201c][^"\u201d]*["\u201d]?)|(?<!\S)(?:(folder|type|source):(?:"([^"]+)"|(\S+))|#(\S+))/gi,
      (all, quoted, filter, long, short, tag) => {
        if (quoted !== undefined) return all;
        if (tag !== undefined) { wanted.push(folded(tag)); return ' '; }
        const value = folded(long ?? short);
        switch (filter.toLowerCase()) {
          case 'folder': {
            const prefix = value.replace(/^\/+|\/+$/g, '') + '/';
            filters.push(entry => entry.path.startsWith(prefix));
            break;
          }
          case 'type': filters.push(entry => entry.kind === value); break;
          case 'source': {
            const source = plain(value);
            filters.push(entry => entry.body.split('\n').some(line =>
              /^(?:\[\d+\]\s*)?source(?: card)?:|^\[\^[^\]]+\]:/.test(line) && line.includes(source)));
          }
        }
        return ' ';
      });
    const cards = [...this.entries].filter(([, entry]) => (manuscripts === null || entry.manuscript === manuscripts) &&
      filters.every(test => test(entry)) && wanted.every(tag => entry.tags.has(tag)));
    const terms = termsOf(words);
    return terms.length ? { ids: this.rank(cards, terms).ids, ranked: true } : { ids: cards.map(([id]) => id).sort(), ranked: false };
  }

  /** Cards whose text holds exactly this, by ID: how the Reader finds the card a highlight made. Never a near match. */
  containing(text: string): string[] {
    const wanted = plain(text);
    return [...this.entries].filter(([, entry]) => !entry.manuscript && entry.body.includes(wanted)).map(([id]) => id).sort();
  }

  /** Go to Card: every word of the query must appear in the title, Zettel ID, path or text (see `rank`).
   * `manuscripts` null searches both. */
  quickOpen(query: string, manuscripts: boolean | null, limit = 40): string[] {
    return this.lookUp(query, manuscripts, limit).ids;
  }

  /** As quickOpen, with the words that were looked for: those typed, or the nearest ones when none matched. */
  lookUp(query: string, manuscripts: boolean | null, limit = 40): { ids: string[]; words: string[] } {
    const terms = termsOf(query);
    if (!terms.length) return { ids: [], words: [] };
    const cards = [...this.entries].filter(([, entry]) => manuscripts === null || entry.manuscript === manuscripts);
    const { ids, words } = this.rank(cards, terms);
    if (terms.length === 1 && terms[0].length >= 3) {
      // Abbreviated titles come after all other results, with closer matches first.
      const found = new Set(ids);
      const short: { id: string; at: number; title: string }[] = [];
      for (const [id, entry] of cards) {
        if (found.has(id)) continue;
        let at = -1;
        for (const letter of terms[0]) {
          at = entry.name.indexOf(letter, at + 1);
          if (at < 0) break;
        }
        if (at >= 0) short.push({ id, at, title: entry.displayTitle });
      }
      ids.push(...short.sort((a, b) => a.at - b.at || standardOrder.compare(a.title, b.title)).map(item => item.id));
    }
    return { ids: ids.slice(0, limit), words };
  }

  /** The cards holding every term, best first: the title itself or the ID, then a title starting with the words, a
   * title word starting with them, the title containing them, an ID starting with them, a title with every word (ties
   * A–Z), then the path, then the text, where the cards with most to say about the rarer words lead. */
  private rank(cards: Array<[string, Entry]>, terms: string[]): { ids: string[]; words: string[] } {
    const typed = this.score(cards, terms.map(term => [term]));
    if (typed.length) return { ids: typed, words: terms };
    // Nothing as typed: a word no card has may be a slip, and one they do have may end differently.
    const near = terms.map(term => {
      if (term.includes(' ')) return [term];
      const known = cards.some(([, entry]) => entry.name.includes(term) || entry.place.includes(term) || entry.body.includes(term) || entry.cardId?.includes(term));
      if (known) return stem(term) === term ? [term] : [term, stem(term)];
      this.vocabulary ??= new Set([...this.entries.values()].flatMap(entry => [...new Set([...wordsIn(entry.name), ...wordsIn(entry.body)])]));
      return nearWords(term, this.vocabulary);
    });
    if (near.some(words => !words.length)) return { ids: [], words: terms };
    return { ids: this.score(cards, near), words: near.flat() };
  }

  /** `rank` for terms that may each be written several ways. */
  private score(cards: Array<[string, Entry]>, terms: string[][]): string[] {
    const phrase = terms.map(term => term[0]).join(' ');
    const matched: Array<{ id: string; entry: Entry; counts: number[] }> = [];
    let length = 0;
    const having = terms.map(() => 0);
    for (const [id, entry] of cards) {
      const has = (word: string) => entry.name.includes(word) || (entry.cardId ?? '').includes(word) || entry.place.includes(word) || entry.body.includes(word);
      const found = terms.map(term => term.some(has));
      found.forEach((yes, at) => { if (yes) having[at] += 1; });
      if (!found.every(Boolean)) continue;
      length += entry.body.length;
      matched.push({ id, entry, counts: terms.map(term => term.reduce((sum, word) => sum + mentions(entry.body, word), 0)) });
    }
    const usual = length / Math.max(1, matched.length) || 1;
    const worth = having.map(count => Math.log(1 + cards.length / Math.max(1, count)));
    return matched.map(({ id, entry, counts }) => {
      const { name, place } = entry;
      const cardId = entry.cardId ?? '';
      let tier: number;
      if (name === phrase || cardId === phrase) tier = 0;
      else if (name.startsWith(phrase)) tier = 1;
      else if (name.split(/[^\p{L}\p{N}]+/u).some(word => word.startsWith(phrase))) tier = 2;
      else if (name.includes(phrase)) tier = 3;
      else if (cardId.startsWith(phrase)) tier = 4;
      else if (terms.every(term => term.some(word => name.includes(word)))) tier = 5;
      else if (place.includes(phrase)) tier = 6;
      else tier = terms.length > 1 && entry.body.includes(phrase) ? 6.5 : 7;
      // A long card isn't better for repeating a word in passing.
      const says = tier < 6 ? 0 : counts.reduce((sum, count, at) => sum + worth[at] * (count / (count + .5 + .7 * entry.body.length / usual)
        + (terms[at].some(word => name.includes(word)) ? 1 : 0)), 0);
      return { id, tier, says, title: entry.displayTitle };
    }).sort((a, b) => a.tier - b.tier || b.says - a.says || standardOrder.compare(a.title, b.title) || (a.id < b.id ? -1 : 1)).map(item => item.id);
  }

  /** Cards that fit a piece of writing, best first: those sharing its rarest words, a word in the title
   * counting double. One common word in common is no fit, so it takes two, or one that few cards have (a few more, when it is in the title). */
  fitting(text: string, limit = 12): string[] {
    const words = [...new Set(plain(text).split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 3 && !COMMON.has(word))
      .map(stem))].slice(-24);
    const cards = [...this.entries].filter(([, entry]) => entry.queryable && !entry.manuscript && !entry.flashcard && !entry.indexSubject);
    const scores = new Map<string, { score: number; hits: number; rare: boolean }>();
    for (const word of words) {
      const starts = new RegExp(`(?<![\\p{L}\\p{N}])${word}`, 'u');
      const has = (text: string) => text.includes(word) && starts.test(text);
      const having = cards.filter(([, entry]) => has(entry.name) || has(entry.body));
      if (!having.length || having.length > Math.max(4, cards.length / 3)) continue;
      const weight = Math.log(1 + cards.length / having.length);
      for (const [id, entry] of having) {
        const found = scores.get(id) ?? { score: 0, hits: 0, rare: false };
        found.score += has(entry.name) ? weight * 2 : weight;
        found.hits += 1;
        found.rare ||= having.length <= 3 || (has(entry.name) && having.length <= cards.length / 20);
        scores.set(id, found);
      }
    }
    const best = Math.max(0, ...[...scores.values()].map(found => found.score));
    return [...scores].filter(([, found]) => (found.hits > 1 || found.rare) && found.score >= best / 3)
      .sort((a, b) => b[1].score - a[1].score || standardOrder.compare(this.entries.get(a[0])!.displayTitle, this.entries.get(b[0])!.displayTitle))
      .slice(0, limit).map(([id]) => id);
  }

  outgoingLinks(id: string): string[] {
    const card = this.entries.get(id);
    if (!card) return [];
    const index = this.links();
    return [...new Set(card.links.map(link => index.resolve(card.path, link)).filter((target): target is string => target !== null))];
  }

  linksFor(id: string): CardLinks {
    const card = this.entries.get(id);
    if (!card) return { incoming: [], outgoing: [] };
    const index = this.links();
    const outgoing = this.outgoingLinks(id);
    const incoming: Array<[string, string]> = [];
    for (const [source, entry] of this.entries) {
      const link = entry.links.find(item => index.resolve(entry.path, item) === id);
      if (link) incoming.push([source, link.snippet]);
    }
    incoming.sort((a, b) => a[0].localeCompare(b[0]));
    return { incoming, outgoing };
  }

  /**
   * Cards joined to another card by a wiki link, either way (universal 1.0.19, for the Inbox). A link to a
   * source in the Bibliography doesn't count: every quote names its source, which isn't processing it.
   */
  connectedIds(): string[] {
    const index = this.links();
    const connected = new Set<string>();
    for (const [source, entry] of this.entries) {
      if (entry.flashcard) continue; // a flashcard's link to its note doesn't file the note
      for (const link of entry.links) {
        const target = index.resolve(entry.path, link);
        if (!target || target === source || this.entries.get(target)?.kind === 'bibliography') continue;
        connected.add(source);
        connected.add(target);
      }
    }
    return [...connected];
  }

  title(id: string): string | null {
    return this.entries.get(id)?.displayTitle ?? null;
  }

  findIndexSubject(title: string): string | null {
    const wanted = folded(title);
    const ids = [...this.entries].filter(([, entry]) => entry.indexSubject && entry.title === wanted).map(([id]) => id).sort();
    return ids[0] ?? null;
  }

  private resolveSubjectLinks(path: string, links: WikiLink[]) {
    const index = this.links();
    return links.map(link => {
      const target = index.resolve(path, link);
      const card = target ? this.entries.get(target) : undefined;
      return { destination: link.destination, label: link.label, target, title: card?.displayTitle ?? null, number: card?.number ?? null };
    });
  }

  indexSubjects(query: string): Subject[] {
    const wanted = plain(query.trim());
    return [...this.entries].filter(([, entry]) => entry.indexSubject && (entry.name.includes(wanted) || entry.body.includes(wanted)))
      .map(([id, entry]) => ({ id, links: this.resolveSubjectLinks(entry.path, entry.links) }));
  }

  /** Subject links of a card's text, with titles and Zettel IDs, for typesetting. */
  indexLinks(id: string, text: string): SubjectLink[] {
    const links = wikiLinks(text);
    return links.length ? this.resolveSubjectLinks(folded(pathOf(id)), links) : [];
  }

  /** The card IDs a text's wiki links resolve to (null where a link resolves to no card). */
  linkTargets(id: string, text: string): Array<string | null> {
    const index = this.links();
    const path = folded(pathOf(id));
    return wikiLinks(text).map(link => index.resolve(path, link));
  }

  /** How an index subject refers to the card: its bare name when unique, else its path. */
  indexReference(id: string): string {
    const card = this.entries.get(id);
    if (!card) throw new Error('Refresh Notes before adding this card.');
    const shortened = pathOf(id);
    const leaf = card.path.split('/').pop();
    const unique = [...this.entries.values()].filter(entry => entry.path.split('/').pop() === leaf).length === 1;
    return unique ? (shortened.split('/').pop() ?? shortened) : shortened;
  }
}
