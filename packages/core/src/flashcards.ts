// Flashcards: spaced repetition on ordinary cards, scheduled with FSRS (the algorithm modern
// Anki uses). A card is a flashcard when it has a back (a `%% back %%` line, everything after it) or
// cloze deletions ({{c1::answer}} or {{c1::answer::hint}}). Its deck is the `deck:` frontmatter
// value, else its folder. A picture with `%% cover … %%` lines asks for what each cover hides. `flashcard: reverse` also asks back → front; `flashcard: typed` asks for the
// answer to be typed. Review history lives in `.notebauer/flashcards.json`, never in the cards.
import { authoredTitle, body, HEADER, metadata } from './text.ts';

// ---------- parsing ----------

export type FlashcardType = 'basic' | 'reverse' | 'typed' | 'cloze' | 'picture';
export interface Flashcard { path: string; key: string; title: string; deck: string; type: FlashcardType; front: string; back: string; clozes: number[];
  /** Filed by a `deck:` line rather than by its folder. */
  named: boolean;
  /** Anki's own ID for a note that was imported. */
  guid: string;
  /** The link back to what it was made from (its `%% source %%` line), as Markdown. */
  source: string;
  /** What hides parts of a picture card's picture. */
  covers: Cover[] }
/** A part of a picture kept from sight, in percent of its width and height. Covers with one number are asked together;
 *  number 0 is never asked. `open`: it shows while another cover is asked. */
export interface Cover { n: number; x: number; y: number; w: number; h: number; oval: boolean; open: boolean; label: string }
/** One thing to review: a side of a card, or one cloze number. */
export interface ReviewItem { id: string; path: string; deck: string; kind: 'forward' | 'reverse' | 'typed' | 'cloze' | 'picture'; cloze: number | null }

export const FLASHCARD_BACK = /^[ \t]*%%[ \t]*back[ \t]*%%[ \t]*$/im;
/** Starts the last part of a flashcard made from something else: the link back to it, never part of the answer. */
export const FLASHCARD_SOURCE = /^[ \t]*%%[ \t]*source[ \t]*%%[ \t]*$/im;
export const FLASHCARD_CLOZE = /\{\{c(\d+)::([\s\S]*?)(?:::([\s\S]*?))?\}\}/g;

/** `%% cover 1: 12.5 30 20 8 = Antioch %%`: number, left, top, width, height; `, oval` and `, open` may follow them. */
const COVER = /^[ \t]*%%[ \t]*cover[ \t]+(\d+):[ \t]*([\d.]+)[ \t]+([\d.]+)[ \t]+([\d.]+)[ \t]+([\d.]+)((?:,[ \t]*[a-z]+)*)[ \t]*(?:=[ \t]*(.*?))?[ \t]*%%[ \t]*$/gim;
/** A picture alone on its line. */
export const PICTURE_LINE = /^[ \t]*!\[[^\]\n]*\]\((?:<([^>\n]+)>|((?:[^()\s]|\([^()\s]*\))+))(?:[ \t]+"[^"\n]*")?\)[ \t]*$/m;

export function readCovers(text: string): Cover[] {
  return [...text.matchAll(COVER)].map(match => {
    const [x, y, w, h] = match.slice(2, 6).map(value => Math.min(100, Number(value)));
    return { n: Number(match[1]), x, y, w, h, oval: /oval/i.test(match[6]), open: /open/i.test(match[6]), label: match[7] ?? '' };
  }).filter(cover => cover.w > 0 && cover.h > 0);
}

export function writeCovers(covers: Cover[]): string {
  const number = (value: number) => String(Math.round(value * 100) / 100);
  return covers.map(({ n, x, y, w, h, oval, open, label }) => {
    const words = label.replace(/%%+/g, '%').replace(/\s+/g, ' ').trim();
    return `%% cover ${n}: ${[x, y, w, h].map(number).join(' ')}${oval ? ', oval' : ''}${open ? ', open' : ''}${words ? ` = ${words}` : ''} %%`;
  }).join('\n');
}

/** A picture card's question and the address of its picture. */
export function pictureParts(card: Flashcard): { question: string; location: string } {
  const match = PICTURE_LINE.exec(card.front);
  return { question: match ? `${card.front.slice(0, match.index).trimEnd()}\n\n${card.front.slice(match.index + match[0].length).trimStart()}`.trim() : card.front, location: match?.[1] ?? match?.[2] ?? '' };
}

/** The deck a card belongs to: its `deck:` value, else its folder (top-level cards: "Default"). */
export function deckOf(path: string, text: string): string {
  const named = metadata(text, 'deck:')?.trim();
  if (named) return named;
  const slash = path.lastIndexOf('/');
  return slash > 0 ? path.slice(0, slash) : 'Default';
}

/** The card as a flashcard, or null when it has neither a back nor clozes. */
export function parseFlashcard(path: string, text: string): Flashcard | null {
  const whole = body(text), origin = FLASHCARD_SOURCE.exec(whole);
  const content = origin ? whole.slice(0, origin.index) : whole;
  const split = FLASHCARD_BACK.exec(content);
  const asked = (split ? content.slice(0, split.index) : content).trim();
  const covers = PICTURE_LINE.test(asked) ? readCovers(asked) : [];
  const picture = covers.some(cover => cover.n > 0);
  const front = picture ? asked.replace(COVER, '').replace(FLASHCARD_CLOZE, '$2').replace(/\n{3,}/g, '\n\n').trim() : asked;
  // Blanks are asked from the front; one that strayed into the back just shows its words.
  const clozes = [...new Set([...front.matchAll(FLASHCARD_CLOZE)].map(match => Number(match[1])))].filter(n => n > 0).sort((a, b) => a - b);
  if (!split && !clozes.length && !picture) return null;
  const back = split ? content.slice(split.index + split[0].length).trim().replace(FLASHCARD_CLOZE, '$2') : '';
  const declared = metadata(text, 'flashcard:')?.trim().toLowerCase();
  const type: FlashcardType = picture ? 'picture' : clozes.length && !split ? 'cloze'
    : declared === 'reverse' || declared === 'typed' ? declared : clozes.length ? 'cloze' : 'basic';
  const title = authoredTitle(text, false) ?? path.split('/').at(-1)!.replace(/\.md$/i, '');
  // Review records follow the card's uid (kept through renames and moves), else its path.
  const key = metadata(text, 'uid:')?.trim() || path;
  return { path, key, title, deck: deckOf(path, text), type, front, back, clozes, covers: picture ? covers : [],
    named: Boolean(metadata(text, 'deck:')?.trim()), guid: metadata(text, 'anki_guid:')?.trim() ?? '',
    source: origin ? whole.slice(origin.index + origin[0].length).trim() : '' };
}

/** Saved while reading, its question still to be written: it waits in Flashcards and isn't asked. */
export const needsQuestion = (card: Flashcard): boolean => card.type !== 'cloze' && card.type !== 'picture' && !card.front;

export function reviewItems(card: Flashcard): ReviewItem[] {
  if (needsQuestion(card)) return [];
  const item = (suffix: string, kind: ReviewItem['kind'], cloze: number | null = null): ReviewItem =>
    ({ id: `${card.key}#${suffix}`, path: card.path, deck: card.deck, kind, cloze });
  if (card.type === 'cloze') return card.clozes.map(n => item(`c${n}`, 'cloze', n));
  if (card.type === 'picture') return [...new Set(card.covers.map(cover => cover.n))].filter(n => n > 0).sort((a, b) => a - b).map(n => item(`c${n}`, 'picture', n));
  if (card.type === 'reverse') return [item('forward', 'forward'), item('reverse', 'reverse')];
  if (card.type === 'typed') return [item('typed', 'typed')];
  return [item('forward', 'forward')];
}

/** How a blank and the words it hid are written: Markdown for print, or marks the study screen draws itself. */
export interface BlankMarks { gap: (hint: string) => string; found: (words: string) => string }
const MARKDOWN_BLANKS: BlankMarks = { gap: hint => `[${hint || '…'}]`, found: words => `**${words}**` };
/** Private characters around a blank (GAP) and around found words (FOUND), so what stands next to them can't change how they look. */
export const GAP = ['\uE000', '\uE001'], FOUND = ['\uE002', '\uE003'];
export const DRAWN_BLANKS: BlankMarks = { gap: hint => `${GAP[0]}${hint || '…'}${GAP[1]}`, found: words => `${FOUND[0]}${words}${FOUND[1]}` };

/** A cover as it is drawn: the one asked for, another that stays shut, or the one now lifted. */
export interface DrawnCover { x: number; y: number; w: number; h: number; oval: boolean; kind: 'ask' | 'shut' | 'found' }
/** The covers on an item's picture, before or after its answer. The others stay shut: they are questions of their own. */
export function drawnCovers(card: Flashcard, item: ReviewItem, shown: boolean): DrawnCover[] {
  return card.covers.filter(cover => cover.n === item.cloze || !cover.open)
    .map(({ n, x, y, w, h, oval }) => ({ x, y, w, h, oval, kind: n !== item.cloze ? 'shut' : shown ? 'found' : 'ask' }));
}

/** What to show for an item: the question, and the answer revealed under it. */
export function itemSides(card: Flashcard, item: ReviewItem, marks = MARKDOWN_BLANKS): { question: string; answer: string } {
  if (item.kind === 'cloze') {
    const text = card.front;
    const question = text.replace(FLASHCARD_CLOZE, (_all, n, answer, hint) => Number(n) === item.cloze ? marks.gap(hint?.trim() ?? '') : answer);
    const answer = text.replace(FLASHCARD_CLOZE, (_all, n, answer) => Number(n) === item.cloze ? marks.found(answer) : answer);
    return { question, answer: card.back ? `${answer}\n\n${card.back}` : answer };
  }
  if (item.kind === 'picture') {
    const labels = [...new Set(card.covers.filter(cover => cover.n === item.cloze && cover.label).map(cover => cover.label))].join(', ');
    return { question: card.front, answer: [labels && marks.found(labels), card.back].filter(Boolean).join('\n\n') };
  }
  if (item.kind === 'reverse') return { question: card.back, answer: card.front };
  return { question: card.front, answer: card.back };
}

/** The expected typed answer: the back without Markdown marks, first line. */
export function typedAnswer(card: Flashcard): string {
  return card.back.split('\n').find(line => line.trim())?.replace(/[*_`~=#>]/g, '').trim() ?? '';
}

/** How close a typed answer is: exact (ignoring case, spacing and punctuation at the ends), close, or wrong. */
export function compareTyped(given: string, expected: string): 'exact' | 'close' | 'wrong' {
  const clean = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').replace(/^[\s.,;:!?"'“”‘’]+|[\s.,;:!?"'“”‘’]+$/g, '');
  const a = clean(given), b = clean(expected);
  if (a === b) return 'exact';
  if (!a || !b) return 'wrong';
  return editDistance(a, b) <= Math.max(1, Math.floor(b.length / 6)) ? 'close' : 'wrong';
}

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    previous = row;
  }
  return previous[b.length];
}

/** A new flashcard's text (frontmatter comes from the drafts layer). */
export function flashcardTemplate(type: FlashcardType, front = '', back = ''): string {
  if (type === 'picture') return `${front}\n`;
  if (type === 'cloze') return `${front || 'The {{c1::answer}} goes here.'}\n`;
  return `${front || 'Question'}\n\n%% back %%\n\n${back || 'Answer'}\n`;
}

// ---------- scheduling (FSRS-5) ----------

export type Rating = 1 | 2 | 3 | 4; // Again, Hard, Good, Easy
export type ItemState = 'new' | 'learning' | 'review' | 'relearning';
export interface Schedule {
  state: ItemState; due: number; stability: number; difficulty: number;
  reps: number; lapses: number; last: number | null; step: number;
}
export interface ReviewLog { id: string; at: number; rating: Rating; state: ItemState; interval: number }

/** FSRS-5's published default parameters. */
export const FSRS_WEIGHTS = [0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925,
  1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621];
const DECAY = -0.5;
const FACTOR = 19 / 81;
const DAY = 86_400_000;
const MINUTE = 60_000;
export const DESIRED_RETENTION = 0.9;
const MAX_INTERVAL = 36_500;
// Learning steps in minutes: new and relearning cards come back the same day before graduating.
const LEARNING = { again: 1, hard: 6, good: 10 };
const RELEARNING = { again: 5, hard: 10 };

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Scheduler settings: FSRS weights (defaults, or trained on your reviews) and the recall to aim for. */
export interface FsrsParams { w: number[]; retention: number }
export const DEFAULT_PARAMS: FsrsParams = { w: FSRS_WEIGHTS, retention: DESIRED_RETENTION };

export function newSchedule(now: number): Schedule {
  return { state: 'new', due: now, stability: 0, difficulty: 0, reps: 0, lapses: 0, last: null, step: 0 };
}

export function retrievability(elapsedDays: number, stability: number): number {
  return stability > 0 ? Math.pow(1 + FACTOR * elapsedDays / stability, DECAY) : 0;
}

/** Days until recall falls to the desired retention (1 day at least). */
export function intervalFor(stability: number, retention = DESIRED_RETENTION): number {
  const days = stability / FACTOR * (Math.pow(retention, 1 / DECAY) - 1);
  return clamp(Math.round(days), 1, MAX_INTERVAL);
}

// FSRS-5's memory model. Exported for the optimizer.
export const initialStability = (w: number[], rating: Rating) => Math.max(w[rating - 1], 0.1);
export const initialDifficulty = (w: number[], rating: Rating) => clamp(w[4] - Math.exp(w[5] * (rating - 1)) + 1, 1, 10);
export function nextDifficulty(w: number[], d: number, rating: Rating): number {
  const delta = -w[6] * (rating - 3);
  const damped = d + delta * (10 - d) / 9;
  return clamp(w[7] * initialDifficulty(w, 4) + (1 - w[7]) * damped, 1, 10);
}
export function recallStability(w: number[], d: number, s: number, r: number, rating: Rating): number {
  const hard = rating === 2 ? w[15] : 1, easy = rating === 4 ? w[16] : 1;
  return s * (Math.exp(w[8]) * (11 - d) * Math.pow(s, -w[9]) * (Math.exp(w[10] * (1 - r)) - 1) * hard * easy + 1);
}
export function forgetStability(w: number[], d: number, s: number, r: number): number {
  return Math.min(s, w[11] * Math.pow(d, -w[12]) * (Math.pow(s + 1, w[13]) - 1) * Math.exp(w[14] * (1 - r)));
}
export const shortTermStability = (w: number[], s: number, rating: Rating) => s * Math.exp(w[17] * (rating - 3 + w[18]));

/** The schedule after answering `rating` at `now`. */
export function review(previous: Schedule, rating: Rating, now: number, params: FsrsParams = DEFAULT_PARAMS): Schedule {
  const { w, retention } = params;
  const s0 = previous;
  const elapsed = s0.last == null ? 0 : Math.max(0, (now - s0.last) / DAY);
  const next: Schedule = { ...s0, reps: s0.reps + 1, last: now };
  const minutes = (m: number) => now + m * MINUTE;
  const days = (d: number) => now + d * DAY;
  const interval = (s: number) => intervalFor(s, retention);

  if (s0.state === 'new') {
    next.stability = initialStability(w, rating);
    next.difficulty = initialDifficulty(w, rating);
    if (rating === 4) return { ...next, state: 'review', due: days(interval(next.stability)), step: 0 };
    return { ...next, state: 'learning', step: 0, due: minutes(rating === 1 ? LEARNING.again : rating === 2 ? LEARNING.hard : LEARNING.good) };
  }

  if (s0.state === 'learning' || s0.state === 'relearning') {
    next.difficulty = nextDifficulty(w, s0.difficulty, rating);
    next.stability = elapsed < 1 ? shortTermStability(w, s0.stability, rating)
      : recallStability(w, s0.difficulty, s0.stability, retrievability(elapsed, s0.stability), rating);
    if (rating === 1) return { ...next, step: 0, due: minutes(s0.state === 'learning' ? LEARNING.again : RELEARNING.again) };
    if (rating === 2) return { ...next, due: minutes(s0.state === 'learning' ? LEARNING.hard : RELEARNING.hard) };
    const good = interval(next.stability);
    return { ...next, state: 'review', step: 0, due: days(rating === 4 ? Math.max(good, interval(s0.stability) + 1, 2) : good) };
  }

  // Review.
  const r = retrievability(elapsed, s0.stability);
  next.difficulty = nextDifficulty(w, s0.difficulty, rating);
  if (rating === 1) {
    next.stability = forgetStability(w, s0.difficulty, s0.stability, r);
    return { ...next, state: 'relearning', lapses: s0.lapses + 1, step: 0, due: minutes(RELEARNING.hard) };
  }
  const sHard = recallStability(w, s0.difficulty, s0.stability, r, 2);
  const sGood = recallStability(w, s0.difficulty, s0.stability, r, 3);
  const sEasy = recallStability(w, s0.difficulty, s0.stability, r, 4);
  // Intervals always grow Hard < Good < Easy.
  let hard = interval(sHard), good = interval(sGood), easy = interval(sEasy);
  hard = Math.min(hard, good);
  good = Math.max(good, hard + 1);
  easy = Math.max(easy, good + 1);
  next.stability = rating === 2 ? sHard : rating === 3 ? sGood : sEasy;
  return { ...next, state: 'review', due: days(rating === 2 ? hard : rating === 3 ? good : easy) };
}

/** The wait each answer would give, for the rating buttons ("1m", "10m", "3d", "2mo"). */
export function previewIntervals(schedule: Schedule, now: number, params: FsrsParams = DEFAULT_PARAMS): Record<Rating, string> {
  const out = {} as Record<Rating, string>;
  for (const rating of [1, 2, 3, 4] as Rating[]) out[rating] = formatWait(review(schedule, rating, now, params).due - now);
  return out;
}

export function formatWait(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / MINUTE));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.round(ms / DAY);
  if (days < 31) return `${days}d`;
  if (days < 365) return `${Math.round(days / 30.4)}mo`;
  return `${(days / 365).toFixed(days < 3650 ? 1 : 0)}y`;
}

// ---------- the review file ----------

export const FLASHCARDS_FILE = '.notebauer/flashcards.json';
/** Weights trained on this vault's reviews (see fsrs-optimizer.ts), with how well they fit. */
export interface TrainedParams { w: number[]; trainedAt: number; reviews: number; logLoss: number; logLossDefault: number; rmse: number; rmseDefault: number }
export interface FlashcardData {
  version: 1; newPerDay: number; items: Record<string, Schedule>; log: ReviewLog[];
  /** Recall to aim for, 0.70 to 0.97 (Anki's "desired retention"). */
  retention: number;
  trained: TrainedParams | null;
  /** Decks made with New Deck that may not have cards yet. */
  decks: string[];
  /** Cards set aside, by key: until a time, or 0 for until they are brought back. */
  paused: Record<string, number>;
  /** More new cards than the limit, asked for on one day (its start). */
  extra: { day: number; count: number } | null;
}

export function emptyFlashcardData(): FlashcardData {
  return { version: 1, newPerDay: 20, items: {}, log: [], retention: DESIRED_RETENTION, trained: null, decks: [], paused: {}, extra: null };
}

/** The scheduler settings this vault uses: its trained weights if any, and its desired retention. */
export function paramsOf(data: FlashcardData): FsrsParams {
  return { w: data.trained?.w ?? FSRS_WEIGHTS, retention: data.retention };
}

/** A deck name tidied the way decks are shown: trimmed, no empty or leading/trailing "/" parts. */
export function cleanDeckName(name: string): string {
  return name.split('/').map(part => part.trim().replace(/\s+/g, ' ')).filter(Boolean).join('/');
}

export function addDeck(data: FlashcardData, name: string): FlashcardData {
  const deck = cleanDeckName(name);
  if (!deck || data.decks.some(d => d.toLowerCase() === deck.toLowerCase())) return data;
  return { ...data, decks: [...data.decks, deck].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })) };
}

export function normalizeFlashcardData(value: unknown): FlashcardData {
  const data = emptyFlashcardData();
  const raw = value as Partial<FlashcardData> | null;
  if (!raw || typeof raw !== 'object') return data;
  if (Number.isInteger(raw.newPerDay) && raw.newPerDay! >= 0 && raw.newPerDay! <= 9999) data.newPerDay = raw.newPerDay!;
  const states = new Set(['new', 'learning', 'review', 'relearning']);
  for (const [id, item] of Object.entries(raw.items ?? {})) {
    if (item && states.has(item.state) && [item.due, item.stability, item.difficulty, item.reps, item.lapses].every(Number.isFinite)) {
      data.items[id] = { state: item.state, due: item.due, stability: item.stability, difficulty: item.difficulty,
        reps: item.reps, lapses: item.lapses, last: Number.isFinite(item.last) ? item.last : null, step: Number.isFinite(item.step) ? item.step : 0 };
    }
  }
  if (Array.isArray(raw.log)) data.log = raw.log.filter(entry => entry && typeof entry.id === 'string' && Number.isFinite(entry.at)
    && [1, 2, 3, 4].includes(entry.rating)).slice(-20000);
  if (Number.isFinite(raw.retention) && raw.retention! >= 0.7 && raw.retention! <= 0.97) data.retention = raw.retention!;
  const t = raw.trained;
  if (t && Array.isArray(t.w) && t.w.length === FSRS_WEIGHTS.length && t.w.every(Number.isFinite) && Number.isFinite(t.trainedAt)) {
    data.trained = { w: t.w, trainedAt: t.trainedAt, reviews: t.reviews | 0, logLoss: +t.logLoss || 0, logLossDefault: +t.logLossDefault || 0,
      rmse: +t.rmse || 0, rmseDefault: +t.rmseDefault || 0 };
  }
  for (const [key, until] of Object.entries(raw.paused ?? {})) if (Number.isFinite(until) && until >= 0) data.paused[key] = until;
  if (raw.extra && Number.isFinite(raw.extra.day) && Number.isInteger(raw.extra.count) && raw.extra.count > 0) data.extra = { day: raw.extra.day, count: raw.extra.count };
  if (Array.isArray(raw.decks)) for (const d of raw.decks) if (typeof d === 'string') Object.assign(data, addDeck(data, d));
  return data;
}

/** Records an answer: the item's new schedule and a log line. Returns new data (input unchanged). */
export function answer(data: FlashcardData, id: string, rating: Rating, now: number): FlashcardData {
  const before = data.items[id] ?? newSchedule(now);
  const after = review(before, rating, now, paramsOf(data));
  return { ...data, items: { ...data.items, [id]: after },
    log: [...data.log, { id, at: now, rating, state: before.state, interval: Math.round((after.due - now) / MINUTE) }].slice(-20000) };
}

/** Moves review records with cards that were renamed or moved (ids are path#side; a card with a uid keeps its own).
 *  Returns the same data when none of them had any. */
export function renameFlashcards(data: FlashcardData, moves: Array<{ from: string; to: string }>): FlashcardData {
  const places = new Map(moves.map(move => [move.from, move.to]));
  let changed = false;
  const moved = (id: string) => {
    const at = id.lastIndexOf('#'), to = places.get(id.slice(0, at));
    if (to === undefined) return id;
    changed = true;
    return to + id.slice(at);
  };
  const items = Object.fromEntries(Object.entries(data.items).map(([id, item]) => [moved(id), item]));
  const log = data.log.map(entry => { const id = moved(entry.id); return id === entry.id ? entry : { ...entry, id }; });
  const paused = Object.fromEntries(Object.entries(data.paused).map(([key, until]) => { const to = places.get(key); if (to === undefined) return [key, until]; changed = true; return [to, until]; }));
  return changed ? { ...data, items, log, paused } : data;
}

// ---------- queues and stats ----------

const startOfDay = (now: number) => { const d = new Date(now); d.setHours(0, 0, 0, 0); return d.getTime(); };

/** The card a review record belongs to. */
export const keyOf = (id: string): string => id.slice(0, id.lastIndexOf('#'));

/** Set aside: not asked now. */
export function isPaused(data: FlashcardData, key: string, now: number): boolean {
  const until = data.paused[key];
  return until !== undefined && (until === 0 || until > now);
}

/** Sets cards aside until a time (0: until brought back); `null` brings them back. */
export function pauseCards(data: FlashcardData, keys: string[], until: number | null): FlashcardData {
  const paused = { ...data.paused };
  for (const key of keys) if (until === null) delete paused[key]; else paused[key] = until;
  return { ...data, paused };
}
export const startOfTomorrow = (now: number): number => { const d = new Date(now); d.setHours(24, 0, 0, 0); return d.getTime(); };

/** Cards start over as new. What was answered stays in the log, so the statistics do too. */
export function startOver(data: FlashcardData, keys: string[]): FlashcardData {
  const gone = new Set(keys);
  return { ...data, items: Object.fromEntries(Object.entries(data.items).filter(([id]) => !gone.has(keyOf(id)))) };
}

/** Allows more new cards today than the daily limit. */
export function allowMoreToday(data: FlashcardData, count: number, now: number): FlashcardData {
  const day = startOfDay(now);
  return { ...data, extra: { day, count: (data.extra?.day === day ? data.extra.count : 0) + count } };
}

/** Forgotten so often that rereading it again won't help: it wants rewording, or a rest. */
export const isStuck = (schedule: Schedule | undefined): boolean => (schedule?.lapses ?? 0) >= 6;

/** How many more new cards today's limit allows. */
export function newLeftToday(data: FlashcardData, now: number): number {
  const today = startOfDay(now);
  return Math.max(0, data.newPerDay + (data.extra?.day === today ? data.extra.count : 0) - new Set(data.log.filter(entry => entry.at >= today && entry.state === 'new').map(entry => entry.id)).size);
}

/** `cards` counts cards, however many sides each is asked from; `fresh` its new sides (deckTree holds them to today's limit). */
export interface DeckCounts { deck: string; cards: number; total: number; fresh: number; learning: number; due: number }

/** What's waiting today, in Anki's order: learning first, then due reviews, then new cards up to the day's limit. */
export function studyQueue(items: ReviewItem[], data: FlashcardData, now: number, deck: string | null = null): ReviewItem[] {
  const tomorrow = startOfTomorrow(now);
  const chosen = deck == null ? items : items.filter(item => item.deck === deck || item.deck.startsWith(`${deck}/`));
  let newLeft = newLeftToday(data, now);
  const learning: ReviewItem[] = [], due: ReviewItem[] = [], fresh: ReviewItem[] = [];
  for (const item of chosen) {
    if (isPaused(data, keyOf(item.id), now)) continue;
    const schedule = data.items[item.id];
    if (!schedule || schedule.state === 'new') { if (newLeft > 0) { fresh.push(item); newLeft--; } continue; }
    if ((schedule.state === 'learning' || schedule.state === 'relearning') && schedule.due < tomorrow) learning.push(item);
    else if (schedule.state === 'review' && schedule.due < tomorrow) due.push(item);
  }
  const by = (a: ReviewItem, b: ReviewItem) => data.items[a.id].due - data.items[b.id].due;
  // A card's sides are spread apart: never two of the same card back to back when it can be avoided.
  return spread([...learning.sort(by), ...due.sort(by), ...fresh]);
}

function spread(queue: ReviewItem[]): ReviewItem[] {
  const out: ReviewItem[] = [];
  const rest = [...queue];
  while (rest.length) {
    const index = rest.findIndex(item => item.path !== out.at(-1)?.path);
    out.push(...rest.splice(index < 0 ? 0 : index, 1));
  }
  return out;
}

export function deckCounts(items: ReviewItem[], data: FlashcardData, now: number): DeckCounts[] {
  const tomorrow = startOfTomorrow(now);
  const decks = new Map<string, DeckCounts>();
  const paths = new Map<string, Set<string>>();
  for (const deck of data.decks ?? []) decks.set(deck, { deck, cards: 0, total: 0, fresh: 0, learning: 0, due: 0 });
  for (const item of items) {
    const counts = decks.get(item.deck) ?? { deck: item.deck, cards: 0, total: 0, fresh: 0, learning: 0, due: 0 };
    counts.total++;
    const own = paths.get(item.deck) ?? new Set();
    counts.cards = own.add(item.path).size;
    paths.set(item.deck, own);
    decks.set(item.deck, counts);
    if (isPaused(data, keyOf(item.id), now)) continue;
    const schedule = data.items[item.id];
    if (!schedule || schedule.state === 'new') counts.fresh++;
    else if (schedule.due < tomorrow) { if (schedule.state === 'review') counts.due++; else counts.learning++; }
  }
  return [...decks.values()].sort((a, b) => a.deck.localeCompare(b.deck, undefined, { sensitivity: 'base' }));
}

export interface FlashcardStats {
  reviewedToday: number; streak: number; retention30: number | null; mature: number; young: number; fresh: number;
  forecast: number[]; // reviews due on each of the next 7 days (today first)
  /** Reviews each day, whole weeks (Sunday first), 53 of them, ending today; `at` is that day's midnight. */
  byDay: { at: number; count: number }[];
  /** Days studied in that time, and the longest run of them. */
  studied: number; longest: number;
}

/** The sides forgotten most often (three times or more), worst first: they want rewording. */
export function hardest(items: ReviewItem[], data: FlashcardData, now: number, most = 5): ReviewItem[] {
  const lapses = (item: ReviewItem) => data.items[item.id]?.lapses ?? 0;
  const seen = new Set<string>();
  return items.filter(item => lapses(item) >= 3 && !isPaused(data, keyOf(item.id), now))
    .sort((a, b) => lapses(b) - lapses(a)).filter(item => !seen.has(item.path) && seen.add(item.path)).slice(0, most);
}

export function flashcardStats(items: ReviewItem[], data: FlashcardData, now: number): FlashcardStats {
  const today = startOfDay(now);
  const ids = new Set(items.map(item => item.id));
  // What was studied counts even if its card is gone since; how well things are remembered is about the cards there are.
  const log = data.log;
  const dayOf = (at: number) => Math.round((startOfDay(at) - today) / DAY);
  const reviewedToday = log.filter(entry => entry.at >= today).length;
  const days = new Set(log.map(entry => dayOf(entry.at)));
  let streak = 0;
  for (let d = days.has(0) ? 0 : -1; days.has(d); d--) streak++;
  const recent = log.filter(entry => entry.at >= today - 30 * DAY && entry.state === 'review' && ids.has(entry.id));
  const retention30 = recent.length ? recent.filter(entry => entry.rating > 1).length / recent.length : null;
  let mature = 0, young = 0, fresh = 0;
  const forecast = Array(7).fill(0);
  for (const item of items) {
    const schedule = data.items[item.id];
    if (!schedule || schedule.state === 'new') { fresh++; continue; }
    if (schedule.state === 'review' && schedule.stability >= 21) mature++; else young++;
    const day = Math.max(0, dayOf(schedule.due));
    if (day < 7) forecast[day]++;
  }
  const date = new Date(today), before = 52 * 7 + date.getDay();
  const byDay = Array.from({ length: before + 1 }, (_, i) => ({ at: new Date(date.getFullYear(), date.getMonth(), date.getDate() - before + i).getTime(), count: 0 }));
  for (const entry of log) { const d = dayOf(entry.at); if (d >= -before && d <= 0) byDay[d + before].count++; }
  let studied = 0, longest = 0, run = 0;
  for (const { count } of byDay) { run = count ? run + 1 : 0; if (count) studied++; longest = Math.max(longest, run); }
  return { reviewedToday, streak, retention30, mature, young, fresh, forecast, byDay, studied, longest };
}

// ---- Organising decks: rename, nest, move cards ----
// A card's deck is its `deck:` line, or else its folder. Whichever decides is what organising decks changes: folders
// and files move (links and review history follow), or the line is edited; the line goes when the folder says the same.

/** The deck a card gets from its folder alone. */
export function folderDeck(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash > 0 ? path.slice(0, slash) : 'Default';
}

const yamlValue = (value: string) => /^[\wÀ-￿][\wÀ-￿ ./()&'-]*$/.test(value) && !/\s$/.test(value) ? value : JSON.stringify(value);

/** The card's text with its deck set; no `deck:` line when the folder already gives that deck. */
export function withDeck(path: string, text: string, deck: string): string {
  const wanted = cleanDeckName(deck) || 'Default';
  const keep = wanted !== folderDeck(path);
  const found = HEADER.exec(text);
  if (!found) return keep ? `---\ndeck: ${yamlValue(wanted)}\n---\n${text}` : text;
  const block = found[0];
  const newline = block.includes('\r\n') ? '\r\n' : '\n';
  const close = /(\r?\n)(---|\.\.\.)[ \t]*(\r?\n|$)$/.exec(block)!;
  const inner = block.slice(0, close.index).split(/\r?\n/).filter(line => !/^deck:/.test(line));
  if (keep) inner.push(`deck: ${yamlValue(wanted)}`);
  else if (inner.every(line => /^(---)?\s*$/.test(line))) return text.slice(block.length); // nothing left in the header
  return `${inner.join(newline)}${block.slice(close.index)}${text.slice(block.length)}`;
}

/** What a deck becomes when `from` is renamed (or moved) to `to`: itself, or its subdecks along with it. */
export function renamedDeck(deck: string, from: string, to: string): string | null {
  if (deck === from) return to;
  return deck.startsWith(`${from}/`) ? `${to}${deck.slice(from.length)}` : null;
}

/** Why a deck can't be renamed to `to`, or null when it can. Renaming onto another deck merges them. */
export function deckRenameProblem(from: string, to: string): string | null {
  const clean = cleanDeckName(to);
  if (!clean) return 'Give the deck a name.';
  if (from === 'Default') return 'Default holds the cards at the top of the vault; it can’t be renamed.';
  if (clean === from) return null;
  if (clean.startsWith(`${from}/`)) return 'A deck can’t go inside itself.';
  return null;
}

/** The card edits (path → new deck) and new review data for renaming or moving `from` to `to`, subdecks included. */
export function planDeckRename(cards: Flashcard[], data: FlashcardData, from: string, to: string) {
  const target = cleanDeckName(to);
  const moves: Array<{ path: string; deck: string }> = [];
  for (const card of cards) {
    const next = renamedDeck(card.deck, from, target);
    if (next !== null && next !== card.deck) moves.push({ path: card.path, deck: next });
  }
  const decks = data.decks.map(deck => renamedDeck(deck, from, target) ?? deck);
  const next = decks.reduce((acc, deck) => addDeck(acc, deck), { ...data, decks: [] as string[] });
  return { moves, data: next };
}

/** The deck as it would be named inside `parent` (null: at the top). */
export function deckInside(deck: string, parent: string | null): string {
  const leaf = deck.slice(deck.lastIndexOf('/') + 1);
  return parent ? `${parent}/${leaf}` : leaf;
}

export interface DeckRow extends DeckCounts { name: string; depth: number; parent: string | null; children: number }

/** The decks as a tree: every level of "A/B/C" gets a row, a parent's counts include its subdecks. `newLeft` is what
 *  today's limit still allows, so no row promises more new cards than studying it would give. */
export function deckTree(counts: DeckCounts[], newLeft = Infinity): DeckRow[] {
  const rows = new Map<string, DeckRow>();
  const row = (deck: string): DeckRow => {
    let found = rows.get(deck);
    if (!found) {
      const slash = deck.lastIndexOf('/');
      const parent = slash > 0 ? deck.slice(0, slash) : null;
      found = { deck, name: deck.slice(slash + 1), depth: deck.split('/').length - 1, parent, children: 0, cards: 0, total: 0, fresh: 0, learning: 0, due: 0 };
      rows.set(deck, found);
      if (parent) row(parent).children++;
    }
    return found;
  };
  for (const count of counts) {
    row(count.deck);
    for (let deck: string | null = count.deck; deck; deck = rows.get(deck)!.parent) {
      const target = rows.get(deck)!;
      target.cards += count.cards; target.total += count.total; target.fresh += count.fresh; target.learning += count.learning; target.due += count.due;
    }
  }
  const order = (a: DeckRow, b: DeckRow) => {
    const x = a.deck.split('/'), y = b.deck.split('/');
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      const c = x[i].localeCompare(y[i], undefined, { sensitivity: 'base', numeric: true });
      if (c) return c;
    }
    return x.length - y.length;
  };
  for (const item of rows.values()) item.fresh = Math.min(item.fresh, newLeft);
  return [...rows.values()].sort(order);
}

/** Removes an empty deck (one with no cards in it or its subdecks). */
export function removeEmptyDeck(data: FlashcardData, deck: string): FlashcardData {
  return { ...data, decks: data.decks.filter(name => name !== deck && !name.startsWith(`${deck}/`)) };
}
