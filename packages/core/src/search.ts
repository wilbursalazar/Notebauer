// The in-memory index of the open vault: search, wiki links and backlinks, and index subjects.
// Kept current card by card as the vault is listed and saved. Port of search.rs and links.rs.
import { parseFlashcard, reviewItems, type ReviewItem } from './flashcards.ts';
import { folded, HEADER, tags } from './text.ts';
import { validNumber } from './text.ts';
import { NOTEBAUER_FOLDER, visible } from './fs.ts';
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
  displayTitle: string;
  cardId: string | null;
  number: string | null;
  body: string;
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

  clear() { this.entries.clear(); this.linkIndex = null; }

  remove(id: string) {
    if (this.entries.delete(id)) this.linkIndex = null;
  }

  update(card: Card, text: string) {
    const isNew = !this.entries.has(card.id);
    this.entries.set(card.id, {
      kind: card.kind,
      queryable: !card.external && !card.id.startsWith(NOTEBAUER_FOLDER + '/') && card.id.split('/').every(visible),
      path: folded(pathOf(card.id)),
      title: folded(card.title),
      displayTitle: card.title,
      cardId: card.number ? folded(card.number) : null,
      number: card.number && validNumber(card.number) ? card.number : null,
      body: folded(text),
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
    const phrase = term(match), content = term(body), type = term(kind);
    const directory = term(folder).replace(/\/+$/, '');
    const cards = [];
    let skipped = 0;
    for (const [path, entry] of this.entries) {
      if (!entry.queryable || (type && entry.kind !== type)) continue;
      if (directory && !entry.path.startsWith(directory + '/')) continue;
      if (phrase && !entry.title.includes(phrase) && !(entry.path + '.md').includes(phrase)) continue;
      if (content && !entry.body.includes(content)) continue;
      if (!wanted.every(tag => entry.tags.has(tag))) continue;
      if (skipped++ < offset) continue;
      if (cards.length === limit) return { cards, hasMore: true };
      cards.push({ path, title: entry.displayTitle, kind: entry.kind, number: entry.number, tags: [...entry.tags] });
    }
    return { cards, hasMore: false };
  }

  /** Cards matching every #tag and containing the remaining words as a phrase, sorted by ID. */
  find(query: string, manuscripts: boolean | null): string[] {
    const wanted: string[] = [];
    const words: string[] = [];
    const filters: Array<(entry: Entry) => boolean> = [];
    for (const token of query.matchAll(/(?:^|\s)(?:(folder|type|source):(?:"([^"]+)"|(\S+))|(\S+))/gi)) {
      const word = token[4];
      if (token[1]) {
        const value = folded(token[2] ?? token[3]);
        switch (token[1].toLowerCase()) {
          case 'folder': {
            const prefix = value.replace(/^\/+|\/+$/g, '') + '/';
            filters.push(entry => entry.path.startsWith(prefix));
            break;
          }
          case 'type': filters.push(entry => entry.kind === value); break;
          case 'source': filters.push(entry => entry.body.split('\n').some(line =>
            /^(?:\[\d+\]\s*)?source(?: card)?:|^\[\^[^\]]+\]:/.test(line) && line.includes(value))); break;
        }
      } else if (word.startsWith('#') && word.length > 1) wanted.push(folded(word.slice(1)));
      else words.push(word);
    }
    const phrase = folded(words.join(' '));
    const found: string[] = [];
    for (const [id, entry] of this.entries) {
      if ((manuscripts !== null && entry.manuscript !== manuscripts) || !filters.every(test => test(entry)) || !wanted.every(tag => entry.tags.has(tag))) continue;
      if (!phrase || entry.path.includes(phrase) || entry.title.includes(phrase) || entry.cardId?.includes(phrase) || entry.body.includes(phrase)) found.push(id);
    }
    return found.sort();
  }

  /** Go to Card (Swift's QuickOpen.rank): every word of the query must appear in the title, Zettel ID,
   * path or text; the title itself or the ID first, then a title starting with the query, then a
   * title word starting with it, then the title containing it, then an ID starting with it, then a
   * title with every word, then the path; ties A–Z by title. `manuscripts` null searches both. */
  quickOpen(query: string, manuscripts: boolean | null, limit = 40): string[] {
    const words = folded(query).split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const phrase = words.join(' ');
    const scored: { id: string; score: number; title: string }[] = [];
    for (const [id, entry] of this.entries) {
      if (manuscripts !== null && entry.manuscript !== manuscripts) continue;
      const cardId = entry.cardId ?? '';
      if (!words.every(word => entry.title.includes(word) || cardId.includes(word) || entry.path.includes(word) || entry.body.includes(word))) {
        // Abbreviated titles come after all literal results, with closer matches first.
        if (words.length === 1 && phrase.length >= 3) {
          let at = -1;
          for (const letter of phrase) {
            at = entry.title.indexOf(letter, at + 1);
            if (at < 0) break;
          }
          if (at >= 0) scored.push({ id, score: 8 + at, title: entry.displayTitle });
        }
        continue;
      }
      let score: number;
      if (entry.title === phrase || cardId === phrase) score = 0;
      else if (entry.title.startsWith(phrase)) score = 1;
      else if (entry.title.split(/[^\p{L}\p{N}]+/u).some(word => word.startsWith(phrase))) score = 2;
      else if (entry.title.includes(phrase)) score = 3;
      else if (cardId.startsWith(phrase)) score = 4;
      else if (words.every(word => entry.title.includes(word))) score = 5;
      else if (entry.path.includes(phrase)) score = 6;
      else score = words.length > 1 && entry.body.includes(phrase) ? 6.5 : 7;
      scored.push({ id, score, title: entry.displayTitle });
    }
    return scored.sort((a, b) => a.score - b.score || standardOrder.compare(a.title, b.title)).slice(0, limit).map(item => item.id);
  }

  /** Cards that fit a piece of writing, best first: those sharing its rarest words, a word in the title
   * counting double. One common word in common is no fit, so it takes two, or one that few cards have (a few more, when it is in the title). */
  fitting(text: string, limit = 12): string[] {
    const words = [...new Set(folded(text).split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 3 && !COMMON.has(word))
      .map(word => word.replace(/(?<=.{4})(?:ing|ed|es|s)$/u, '')))].slice(-24);
    const cards = [...this.entries].filter(([, entry]) => entry.queryable && !entry.manuscript && !entry.flashcard && !entry.indexSubject);
    const scores = new Map<string, { score: number; hits: number; rare: boolean }>();
    for (const word of words) {
      const starts = new RegExp(`(?<![\\p{L}\\p{N}])${word}`, 'u');
      const has = (text: string) => text.includes(word) && starts.test(text);
      const having = cards.filter(([, entry]) => has(entry.title) || has(entry.body));
      if (!having.length || having.length > Math.max(4, cards.length / 3)) continue;
      const weight = Math.log(1 + cards.length / having.length);
      for (const [id, entry] of having) {
        const found = scores.get(id) ?? { score: 0, hits: 0, rare: false };
        found.score += has(entry.title) ? weight * 2 : weight;
        found.hits += 1;
        found.rare ||= having.length <= 3 || (has(entry.title) && having.length <= cards.length / 20);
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
    const wanted = folded(query.trim());
    return [...this.entries].filter(([, entry]) => entry.indexSubject && (entry.title.includes(wanted) || entry.body.includes(wanted)))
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
