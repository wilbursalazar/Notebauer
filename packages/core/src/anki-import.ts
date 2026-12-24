// Bringing Anki notes in. Every note is judged by itself: what it contains (blanks, a front and a back, a third
// field) decides what it becomes, not the name of its note type, and a note that can't come in never holds up
// the others. Reads Anki's text exports and CSV here; .apkg decks come from node/anki-package.ts in the same shape.
import { cleanDeckName, FLASHCARD_CLOZE, writeCovers, type Cover, type FlashcardType, type Schedule } from './flashcards.ts';
import { cleanTitle } from './drafts.ts';
import { isManuscriptFolder } from './vault.ts';

export interface AnkiField { name: string; value: string }
export interface AnkiNote {
  guid: string; type: string; fields: AnkiField[]; tags: string; deck: string; html: boolean;
  /** From a deck file, which says how each type asks its questions. */
  front?: number[]; back?: number[]; typed?: boolean; reverse?: boolean;
  /** Where Anki had got to with each side: its card number (0 first) → schedule. */
  schedules?: Record<number, Schedule>;
}
export interface ImportCard {
  deck: string; type: FlashcardType; front: string; back: string; guid: string; tags: string; media: string[];
  schedules: Record<string, Schedule>;
}
export type SkipReason = 'occlusion' | 'front' | 'back' | 'picture' | 'sound';
export interface ImportPlan {
  cards: ImportCard[]; duplicates: number; skipped: Array<{ reason: SkipReason; text: string }>;
  /** Notes that come in without a picture or recording the file doesn't hold. */
  incomplete: number; decks: string[]; counts: Record<FlashcardType, number>;
}

// ---------- delimited text ----------

const SEPARATORS: Record<string, string> = { comma: ',', semicolon: ';', tab: '\t', space: ' ', pipe: '|', colon: ':' };

/** Rows of a CSV or tab-separated file. A quote only opens a quoted cell at its start; a stray one is just text. */
export function parseRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], i = 0;
  const plainEnd = (from: number) => {
    let end = from;
    while (end < text.length && text[end] !== delimiter && text[end] !== '\n' && text[end] !== '\r') end++;
    return end;
  };
  while (i < text.length) {
    let value = '', quoted = false;
    if (text[i] === '"') {
      let at = i + 1, part = '';
      for (;;) {
        const end = text.indexOf('"', at);
        if (end < 0) break;
        part += text.slice(at, end);
        if (text[end + 1] === '"') { part += '"'; at = end + 2; continue; }
        const next = text[end + 1];
        if (next === undefined || next === delimiter || next === '\n' || next === '\r') { quoted = true; value = part; i = end + 1; }
        break;
      }
    }
    if (!quoted) { const end = plainEnd(i); value = text.slice(i, end); i = end; }
    row.push(value);
    if (text[i] === delimiter) { i++; if (i < text.length) continue; row.push(''); }
    if (text[i] === '\r') i++;
    if (text[i] === '\n') i++;
    if (row.some(cell => cell.trim())) rows.push(row);
    row = [];
  }
  return rows;
}

export interface AnkiText { notes: AnkiNote[] | null; rows: string[][] }

/** An Anki text export gives its notes; any other table gives its rows, for the person to say which column is which. */
export function readAnkiText(text: string, name = ''): AnkiText {
  let rest = text.replace(/^\uFEFF/, '');
  let delimiter = /\.(txt|tsv)$/i.test(name) ? '\t' : ',';
  let html = false, found = false, names = '';
  const columns = new Map<string, number>();
  const fixed = new Map<string, string>();
  for (;;) {
    const line = /^[^\r\n]*/.exec(rest)![0];
    const setting = /^#(separator|html|columns|deck|notetype|tags|guid|if matches|(?:deck|notetype|guid|tags) column):(.*)$/i.exec(line);
    if (!setting) break;
    const key = setting[1].toLowerCase(), value = setting[2];
    // "#tags: see above" can also be somebody's first question: only a file that has begun with settings may use these.
    if (!found && ['deck', 'notetype', 'tags', 'guid', 'if matches'].includes(key)) break;
    if (key === 'separator') {
      const separator = SEPARATORS[value.trim().toLowerCase()] ?? (value === '\t' ? value : value.trim());
      if (separator.length !== 1) throw new Error(`This export uses a separator Notebauer doesn’t know: ${value.trim()}.`);
      delimiter = separator;
    } else if (key === 'html') html = /^true$/i.test(value.trim());
    else if (key === 'columns') names = value;
    else if (key.endsWith(' column')) {
      const at = Number(value.trim()) - 1;
      if (!Number.isInteger(at) || at < 0 || columns.has(key) || [...columns.values()].includes(at)) {
        throw new Error('This Anki export’s column list is damaged. Export it from Anki again.');
      }
      columns.set(key, at);
    } else if (value.trim()) fixed.set(key, value.trim());
    found = true;
    rest = rest.slice(line.length).replace(/^\r?\n/, '');
  }
  if (!rest.trim()) throw new Error('This file has no notes in it.');
  const rows = parseRows(rest, delimiter);
  if (!found) return { notes: null, rows };
  const width = Math.max(...rows.map(row => row.length));
  const special = new Set(columns.values());
  const titles = names ? parseRows(names, delimiter)[0] ?? [] : [];
  const fields = Array.from({ length: width }, (_, i) => i).filter(i => !special.has(i));
  const cell = (row: string[], key: string) => (columns.has(`${key} column`) ? row[columns.get(`${key} column`)!] : undefined) ?? fixed.get(key) ?? '';
  return { rows, notes: rows.map(row => ({
    guid: cell(row, 'guid'), type: cell(row, 'notetype').trim(), deck: cell(row, 'deck').trim(), tags: cell(row, 'tags'), html,
    fields: fields.map(i => ({ name: titles[i]?.trim() ?? '', value: row[i] ?? '' })),
  })) };
}

export interface TableMap { header: boolean; front: number; back: number; tags: number }

/** A first guess at a plain table's columns: names it recognises in the first row, else first → front, second → back. */
export function guessTable(rows: string[][]): TableMap {
  const first = (rows[0] ?? []).map(cell => cell.trim().toLowerCase());
  const find = (words: RegExp) => first.findIndex(cell => words.test(cell));
  const front = find(/^(front|question|prompt|term|word|text|q)$/), back = find(/^(back|answer|definition|meaning|translation|extra|a)$/);
  const tags = find(/^(tags?|labels?)$/);
  const header = front >= 0 || back >= 0 || tags >= 0;
  const free = first.map((_, i) => i).filter(i => i !== front && i !== back && i !== tags);
  const f = front >= 0 ? front : free.shift() ?? 0;
  return { header, front: f, back: back >= 0 ? back : free.shift() ?? -1, tags };
}

export function tableNotes(rows: string[][], map: TableMap): AnkiNote[] {
  const titles = map.header ? rows[0] : [];
  const width = Math.max(0, ...rows.map(row => row.length));
  const rest = Array.from({ length: width }, (_, i) => i).filter(i => i !== map.front && i !== map.back && i !== map.tags);
  const order = [map.front, ...(map.back >= 0 ? [map.back] : []), ...(map.header ? rest : [])];
  return rows.slice(map.header ? 1 : 0).map(row => ({
    guid: '', type: '', deck: '', tags: map.tags >= 0 ? row[map.tags] ?? '' : '',
    html: row.some(cell => /<\/?[a-z][^>]*>|&(?:#\d+|#x[\da-f]+|[a-z]+);/i.test(cell)),
    fields: order.map(i => ({ name: titles[i]?.trim() ?? '', value: row[i] ?? '' })),
  }));
}

// ---------- Anki's HTML → the card's Markdown ----------

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: '\'', nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ', zwnj: '', zwj: '\u200d',
  mdash: '—', ndash: '–', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', bull: '•', middot: '·', deg: '°', times: '×', divide: '÷',
  plusmn: '±', minus: '−', rarr: '→', larr: '←', harr: '↔', rArr: '⇒', lArr: '⇐', hArr: '⇔', uarr: '↑', darr: '↓', le: '≤', ge: '≥', ne: '≠', asymp: '≈', equiv: '≡',
  infin: '∞', radic: '√', sum: '∑', int: '∫', part: '∂', isin: '∈', forall: '∀', exist: '∃', micro: 'µ', para: '¶', sect: '§', copy: '©', reg: '®', trade: '™',
  euro: '€', pound: '£', yen: '¥', cent: '¢', frac12: '½', frac14: '¼', frac34: '¾', sup1: '¹', sup2: '²', sup3: '³', prime: '′', Prime: '″', dagger: '†', Dagger: '‡',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ',
  pi: 'π', rho: 'ρ', sigma: 'σ', sigmaf: 'ς', tau: 'τ', upsilon: 'υ', phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω' };
const ACCENTS: Record<string, string> = { acute: '\u0301', grave: '\u0300', circ: '\u0302', uml: '\u0308', tilde: '\u0303', cedil: '\u0327' };

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|[a-z][a-z\d]{1,9});/gi, (whole, name: string) => {
    if (name[0] === '#') {
      const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return code === 0xa0 ? ' ' : code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : whole;
    }
    if (Object.hasOwn(ENTITIES, name)) return ENTITIES[name];
    const accent = /^([a-z])(acute|grave|circ|uml|tilde|cedil)$/i.exec(name);
    return accent ? (accent[1] + ACCENTS[accent[2]]).normalize('NFC') : whole;
  });
}

interface Element { tag: string; attrs: string; children: Array<Element | string> }
const VOID = new Set(['br', 'img', 'hr', 'input', 'wbr', 'col', 'source', 'meta', 'link']);
const CLOSES: Record<string, string[]> = { li: ['li'], td: ['td', 'th'], th: ['td', 'th'], tr: ['td', 'th', 'tr'], p: ['p'], dt: ['dt', 'dd'], dd: ['dt', 'dd'] };
const BARRIER = new Set(['ul', 'ol', 'table', 'div', 'blockquote', 'dl']);

function tree(html: string): Element {
  const root: Element = { tag: '', attrs: '', children: [] };
  const stack = [root];
  for (const token of html.match(/<!--[\s\S]*?-->|<\/?[a-z][^\s<>/]*(?:"[^"]*"|'[^']*'|[^'">])*>|[^<]+|</gi) ?? []) {
    if (token.startsWith('<!--')) continue;
    const tag = /^<(\/?)([a-z][^\s<>/]*)((?:"[^"]*"|'[^']*'|[^'">])*)>$/i.exec(token);
    if (!tag) { stack.at(-1)!.children.push(token); continue; }
    const name = tag[2].toLowerCase();
    if (tag[1]) {
      let at = stack.length - 1;
      while (at > 0 && stack[at].tag !== name) at--;
      if (at > 0) stack.length = at;
      continue;
    }
    for (let at = stack.length - 1; CLOSES[name] && at > 0 && !BARRIER.has(stack[at].tag); at--) {
      if (CLOSES[name].includes(stack[at].tag)) { stack.length = at; break; }
    }
    const element = { tag: name, attrs: tag[3], children: [] };
    stack.at(-1)!.children.push(element);
    if (!VOID.has(name) && !/\/$/.test(tag[3])) stack.push(element);
  }
  return root;
}

function attribute(element: Element, name: string): string {
  const found = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(element.attrs);
  return decodeEntities(found?.[1] ?? found?.[2] ?? found?.[3] ?? '');
}

/** Puts marks round each line's words, leaving the spaces at its ends outside (Markdown needs that). */
function mark(text: string, open: string, close = open): string {
  return text.split('\n').map(line => {
    const words = line.trim();
    if (!words || words.startsWith(open) && words.endsWith(close)) return line;
    // A list's own marker stays in front of the bold.
    const [, lead, rest, tail] = /^(\s*(?:(?:[-*+]|\d+\.)\s+)?)([\s\S]*?)(\s*)$/.exec(line)!;
    return rest ? `${lead}${open}${rest}${close}${tail}` : line;
  }).join('\n');
}

const mediaLink = (name: string) => `anki:${encodeURIComponent(name).replace(/[()'!*]/g, ch => `%${ch.charCodeAt(0).toString(16)}`)}`;
const picture = (source: string) => {
  if (/^https?:/i.test(source)) return `[picture](${source.replace(/[()\s]/g, encodeURIComponent)})`;
  if (/^data:/i.test(source) || !source) return '';
  let name = source;
  try { name = decodeURIComponent(source); } catch { /* a bare % in the name */ }
  return `![](${mediaLink(name)})`;
};
const BLOCK = new Set(['div', 'p', 'section', 'article', 'center', 'header', 'footer', 'dl', 'dt', 'dd', 'figure', 'figcaption', 'details', 'summary']);

function render(node: Element | string, depth = 0): string {
  if (typeof node === 'string') return decodeEntities(node);
  const inside = (level = depth) => node.children.map(child => render(child, level)).join('');
  const { tag } = node;
  switch (tag) {
    case 'style': case 'script': case 'head': case 'title': case 'rp': return '';
    case 'br': return '\n';
    case 'hr': return '\n\u0001***\n';
    case 'img': return picture(attribute(node, 'src'));
    case 'b': case 'strong': return mark(inside(), '**');
    case 'i': case 'em': return mark(inside(), '*');
    case 'u': return mark(inside(), '<u>', '</u>');
    case 's': case 'del': case 'strike': return mark(inside(), '~~');
    case 'mark': return mark(inside(), '==');
    case 'sub': return mark(inside(), '<sub>', '</sub>');
    case 'sup': return mark(inside(), '<sup>', '</sup>');
    case 'rt': return ` (${inside().trim()})`;
    case 'code': case 'kbd': case 'tt': return inside().includes('\n') ? inside() : mark(inside(), '`');
    case 'pre': return `\n\`\`\`\n${inside().replace(/^\n|\n$/g, '')}\n\`\`\`\n`;
    case 'blockquote': return `\n${inside().trim().split('\n').map(line => `> ${line}`).join('\n')}\n`;
    case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6': return `\n${'#'.repeat(Number(tag[1]))} ${inside().trim().replace(/\n+/g, ' ')}\n`;
    case 'a': {
      const target = attribute(node, 'href'), words = inside().trim();
      return /^(https?|mailto|obsidian|zotero):/i.test(target) && words && !words.includes('\n') ? `[${words}](${target.replace(/[()\s]/g, encodeURIComponent)})` : inside();
    }
    case 'span': case 'font': {
      // Cards in Plain Text writes a blank as a span that carries its answer.
      if (/(?:^|\s)cloze(?:\s|$)/.test(attribute(node, 'class')) && attribute(node, 'data-cloze')) {
        const hint = /^\[(.*)\]$/s.exec(inside().trim())?.[1];
        return `{{c${Number(attribute(node, 'data-ordinal')) || 1}::${toMarkdown(attribute(node, 'data-cloze'))}${hint && hint !== '...' ? `::${hint}` : ''}}}`;
      }
      const style = attribute(node, 'style');
      let text = inside();
      if (/font-weight:\s*(bold|[6-9]00)/i.test(style)) text = mark(text, '**');
      if (/font-style:\s*italic/i.test(style)) text = mark(text, '*');
      if (/text-decoration[^;]*underline/i.test(style)) text = mark(text, '<u>', '</u>');
      if (/background(-color)?:(?!\s*(?:transparent|none|inherit|initial|white|#fff(?:fff)?\b|rgba?\(\s*(?:255[,\s]+){2}255|rgba\([^)]*,\s*0(?:\.0+)?\s*\)))/i.test(style)) text = mark(text, '==');
      return text;
    }
    case 'ul': case 'ol': {
      let number = Number(attribute(node, 'start')) || 1;
      const lines: string[] = [];
      for (const child of node.children) {
        if (typeof child === 'string') { if (child.trim()) lines.push(decodeEntities(child).trim()); continue; }
        if (child.tag === 'ul' || child.tag === 'ol') { lines.push(render(child, depth + 1).replace(/^\n+|\n+$/g, '').split('\n').map(line => `   ${line}`).join('\n')); continue; }
        const text = tidy(child.children.map(part => render(part, depth + 1)).join(''));
        const marker = tag === 'ol' ? `${number++}. ` : '- ';
        lines.push(marker + text.replace(/\n{2,}/g, '\n').split('\n').join(`\n${' '.repeat(marker.length)}`));
      }
      return `\n${lines.join('\n')}\n${depth ? '' : '\n'}`; // the blank line ends the list: without it the next words join its last item
    }
    case 'table': {
      const rows: string[][] = [];
      const collect = (item: Element) => {
        for (const child of item.children) {
          if (typeof child === 'string') continue;
          if (child.tag === 'tr') rows.push(child.children.filter((cell): cell is Element => typeof cell !== 'string')
            .map(cell => tidy(render({ ...cell, tag: '' })).replace(/\n+/g, ' ').replace(/\|/g, '\\|')));
          else collect(child);
        }
      };
      collect(node);
      const width = Math.max(0, ...rows.map(row => row.length));
      if (width < 2) return `\n${rows.flat().join('\n')}\n`;
      const line = (row: string[]) => `| ${Array.from({ length: width }, (_, i) => row[i] ?? '').join(' | ')} |`;
      return `\n\n${[line(rows[0]), `|${' --- |'.repeat(width)}`, ...rows.slice(1).map(line)].join('\n')}\n\n`;
    }
    default: {
      if (!BLOCK.has(tag)) return inside();
      const text = inside();
      // Anki's editor writes an empty line as a block holding only a break.
      return text === '\n' ? '\u0002\n\n\u0002' : `\u0002${text}\u0002`;
    }
  }
}

/** Block edges become one line break each, however many blocks end together; blank lines stay single. */
const tidy = (text: string) => text.replace(/[ \t]*[\u0002\n]*\u0002[\u0002\n]*[ \t]*/g, edge => edge.includes('\n\n') ? '\n\n' : '\n')
  .replace(/\u0001/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

const math = (text: string) => text
  .replace(/\\\[([\s\S]+?)\\\]|\[\$\$\]([\s\S]+?)\[\/\$\$\]/g, (_all, a, b) => `\n\n$$${(a ?? b).trim()}$$\n\n`)
  .replace(/\\\(([\s\S]+?)\\\)|\[\$\]([\s\S]+?)\[\/\$\]/g, (_all, a, b) => `$${(a ?? b).trim().replace(/\s*\n\s*/g, ' ')}$`)
  .replace(/\[latex\]([\s\S]+?)\[\/latex\]/gi, (_all, a) => { const inner = a.trim().replace(/^\$+|\$+$/g, '').replace(/^\\begin\{(?:math|displaymath)\}|\\end\{(?:math|displaymath)\}$/g, '').trim(); return `$${inner.replace(/\s*\n\s*/g, ' ')}$`; });

/** One Anki field as the card's Markdown. */
export function toMarkdown(value: string, html = true): string {
  const sounds = (text: string) => text.replace(/\[sound:([^\]\r\n]+)\]/gi, (_all, name) => ` [▶ ${name.trim().replace(/[[\]]/g, '')}](${mediaLink(name.trim())}) `).replace(/\[anki:tts[^\]]*\]([\s\S]*?)\[\/anki:tts\]/gi, '$1');
  if (!html) return sounds(math(value.replace(/\r\n?/g, '\n'))).trim();
  // Inside a tag's text a line break is only a space to a browser, but Anki's plain fields keep theirs.
  return tidy(sounds(math(tidy(render(tree(value.replace(/\r\n?/g, '\n')))))));
}

// ---------- what each note becomes ----------

const CLOZES = new RegExp(FLASHCARD_CLOZE.source, 'g');
const hasCloze = (text: string) => new RegExp(FLASHCARD_CLOZE.source).test(text);
const BACK_LINE = /^[ \t]*%%[ \t]*back[ \t]*%%[ \t]*$/gim;
const REVERSED = /revers|invert|umgekehrt|gegenläufig|inversé|обратн|反转|反轉|逆/i;
const TYPED = /type in|typed|eintippen|saisi|escrib|digita|ввод|输入|輸入|入力/i;
const OPTIONAL = /optional|opcional|optionnel|opzional|可选|任意/i;
const PLAIN_NAMES = /^(front|back|extra|back extra|text|header|question|answer|field ?\d*)$/i;

/** Anki's Image Occlusion, `{{c1::image-occlusion:rect:left=.1:top=.2:width=.3:height=.1:oi=1}}`, as covers. A polygon becomes the
 *  box around it. Anki writes `oi=1` on shapes that stay shut while another is asked. Words written on the picture are no cover. */
export function occlusionCovers(text: string): Cover[] {
  const covers: Cover[] = [];
  for (const [, n, shape, rest] of text.matchAll(/\{\{c(\d+)::image-occlusion:([a-z]+)((?::[^{}]*?)?)(?:::[^{}]*)?\}\}/gi)) {
    const values = Object.fromEntries(rest.split(':').filter(part => part.includes('=')).map(part => [part.slice(0, part.indexOf('=')), part.slice(part.indexOf('=') + 1)]));
    const number = (name: string) => Number.parseFloat(values[name] ?? '') || 0;
    let [x, y, w, h] = [number('left'), number('top'), number('width'), number('height')];
    if (shape === 'ellipse') [w, h] = [2 * number('rx'), 2 * number('ry')];
    else if (shape === 'polygon') {
      const points = (values.points ?? '').trim().split(/\s+/).map(point => point.split(',').map(Number)).filter(point => point.length === 2 && point.every(Number.isFinite));
      if (points.length < 3) continue;
      const xs = points.map(point => point[0]), ys = points.map(point => point[1]);
      [x, y] = [Math.min(...xs), Math.min(...ys)];
      [w, h] = [Math.max(...xs) - x, Math.max(...ys) - y];
    } else if (shape !== 'rect') continue;
    const right = Math.min(1, x + w), bottom = Math.min(1, y + h);
    x = Math.max(0, x); y = Math.max(0, y);
    if (right - x <= 0 || bottom - y <= 0) continue;
    const percent = (value: number) => Math.round(value * 10_000) / 100;
    covers.push({ n: Number(n), x: percent(x), y: percent(y), w: percent(right - x), h: percent(bottom - y), oval: shape === 'ellipse', open: values.oi !== '1', label: '' });
  }
  return covers;
}

/** A deck's place in the vault: Anki's "A::B" as folders A/B, inside `into` when the person chose one. */
export function deckFolder(deck: string, into = ''): string {
  const parts = deck.split(/::|\x1f/).map(part => cleanTitle(part)).filter(Boolean);
  const path = cleanDeckName([into, ...parts].filter(Boolean).join('/')) || 'Default';
  // Expositions live in Manuscripts and are never flashcards, so a deck of that name gets a folder of its own.
  return isManuscriptFolder(path) || isManuscriptFolder(path.split('/')[0]) ? `Flashcards/${path}` : path;
}

export const frontKey = (deck: string, front: string) => JSON.stringify([deck.toLowerCase(), front.normalize('NFC').replace(/\s+/g, ' ').trim()]);
export const wholeKey = (front: string, back: string) => JSON.stringify([front, back].map(text => text.normalize('NFC').replace(/[\s*_]+/g, ' ').trim()));

/** Cards already in the vault, to leave out of an import: by Anki's own note ID, or by what they say. */
export interface KnownCards { guids: Iterable<string>; keys: Iterable<string> }

export function planImport(notes: AnkiNote[], known: KnownCards, options: { deck: string; into?: string; media?: Iterable<string> | null }): ImportPlan {
  const guids = new Set(known.guids), keys = new Set(known.keys), media = new Set(options.media ?? []);
  const plan: ImportPlan = { cards: [], duplicates: 0, skipped: [], incomplete: 0, decks: [], counts: { basic: 0, reverse: 0, typed: 0, cloze: 0, picture: 0 } };
  const decks = new Set<string>();
  for (const note of notes) {
    const missing = { picture: false, sound: false };
    const used = new Set<string>();
    const read = (value: string) => toMarkdown(value, note.html)
      .replace(/(!?)\[([^\]]*)\]\(anki:([^)]+)\)/g, (whole, image, _label, encoded) => {
        const name = decodeURIComponent(encoded);
        if (media.has(name)) { used.add(name); return whole; }
        missing[image ? 'picture' : 'sound'] = true;
        return '';
      }).replace(BACK_LINE, '').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
    const raw = note.fields.find(field => field.value.trim() && !/image-occlusion:|^\s*<img[^>]*>\s*$/i.test(field.value))?.value ?? '';
    const skip = (reason: SkipReason) => plan.skipped.push({ reason, text: toMarkdown(raw, note.html).replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(CLOZES, '$2').replace(/\s+/g, ' ').trim().slice(0, 80) || note.type || 'An empty note' });
    const occluded = note.fields.find(field => /\{\{c\d+::image-occlusion:/i.test(field.value));
    const covers = occluded ? occlusionCovers(decodeEntities(occluded.value)) : [];
    if (occluded && !covers.some(cover => cover.n > 0)) { skip('occlusion'); continue; }

    let fields = note.fields.map((field, index) => ({ index, name: field.name, text: read(field.value) }));
    let type: FlashcardType, front: string, rest: typeof fields;
    // A deck file says which fields Anki shows, and in what order; the rest (sort keys, IDs) stay behind.
    const answers = (list: typeof fields) => note.back ? note.back.flatMap(at => list.filter(field => field.index === at)) : list;
    const blanks = fields.filter(field => hasCloze(field.text));
    if (occluded) {
      const parts = fields.filter((_field, index) => note.fields[index] !== occluded && fields[index].text);
      const image = parts.find(field => /!\[[^\]]*\]\(anki:/.test(field.text));
      if (!image) { skip('picture'); continue; }
      type = 'picture';
      // Anki shows the header above the picture and the rest under the answer.
      const header = parts.find(field => field !== image && (/^header$/i.test(field.name) || !field.name && field.index === 2));
      front = [header?.text, /!\[[^\]]*\]\(anki:[^)]*\)/.exec(image.text)![0], writeCovers(covers)].filter(Boolean).join('\n\n');
      rest = parts.filter(field => field !== image && field !== header);
    } else if (blanks.length) {
      type = 'cloze';
      // A blank inside a blank can't be asked separately here: the inner one shows its words.
      front = blanks.map(field => field.text).join('\n\n').replace(/\{\{c(\d+)::((?:(?!\}\}).)*?)\{\{c\d+::([^{}]*?)(?:::[^{}]*)?\}\}/gs, '{{c$1::$2$3');
      rest = answers(fields.filter(field => !blanks.includes(field)));
      // Cards in Plain Text repeats the filled-in sentence on the back.
      const filled = front.replace(CLOZES, '$2');
      rest = rest.map(field => field.text.startsWith(filled) ? { ...field, text: field.text.slice(filled.length).trim() } : field);
    } else {
      let reverse = note.reverse ?? REVERSED.test(note.type);
      // "Basic (optional reversed card)": its third field only says whether to ask it both ways.
      if (note.reverse === undefined && reverse && OPTIONAL.test(note.type)) reverse = Boolean(fields[2]?.text);
      if (OPTIONAL.test(note.type) && REVERSED.test(note.type)) fields = fields.filter(field => field.index !== 2);
      type = note.typed ?? TYPED.test(note.type) ? 'typed' : reverse ? 'reverse' : 'basic';
      const asked = (note.front?.length ? note.front : [0]);
      const questions = fields.filter(field => asked.includes(field.index) && field.text);
      front = questions.map(field => field.text).join('\n\n');
      rest = answers(fields.filter(field => !asked.includes(field.index)));
    }
    const filled = rest.filter(field => field.text);
    const labelled = filled.length > 1 || (type === 'cloze' || type === 'picture') && filled.length > 0;
    const back = filled.map((field, i) => {
      if (!labelled || !field.name || PLAIN_NAMES.test(field.name) || i === 0 && type !== 'cloze' && type !== 'picture') return field.text;
      return /\n|^(?:[-*+>|#]|\d+\.) ?/.test(field.text) ? `**${field.name}**\n\n${field.text}` : `**${field.name}:** ${field.text}`;
    }).join('\n\n');
    if (!front) { skip(missing.picture ? 'picture' : missing.sound ? 'sound' : 'front'); continue; }
    if (!back && type !== 'cloze' && type !== 'picture') { skip(missing.picture ? 'picture' : missing.sound ? 'sound' : 'back'); continue; }

    const deck = note.deck ? deckFolder(note.deck, options.into) : deckFolder('', options.deck);
    const guid = note.guid ? encodeURIComponent(note.guid) : '';
    const own = [frontKey(deck, front), wholeKey(front, back)];
    if (guid ? guids.has(guid) || keys.has(own[1]) : own.some(key => keys.has(key))) { plan.duplicates++; continue; }
    if (guid) guids.add(guid); else own.forEach(key => keys.add(key));

    const sides = type === 'cloze' || type === 'picture' ? null : type === 'reverse' ? ['forward', 'reverse'] : [type === 'typed' ? 'typed' : 'forward'];
    const schedules: Record<string, Schedule> = {};
    for (const [ord, schedule] of Object.entries(note.schedules ?? {})) {
      const side = sides ? sides[Number(ord)] : `c${Number(ord) + 1}`;
      if (side) schedules[side] = schedule;
    }
    if (missing.picture || missing.sound) plan.incomplete++;
    decks.add(deck);
    plan.counts[type]++;
    plan.cards.push({ deck, type, front, back, guid, media: [...used], schedules,
      tags: note.tags.replace(/["\\\p{Cc}]/gu, ' ').trim().replace(/\s+/g, ' ') });
  }
  plan.decks = [...decks].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  return plan;
}

// ---------- making cards from what a card already says ----------

/** Questions already written in a card: "Q:" and "A:" lines, tables (first column asks), and {{hide:answer}} blanks. */
export function notesFromCard(content: string, tables: Array<{ header: string[]; rows: string[][] }>): AnkiNote[] {
  const note = (fields: AnkiField[]): AnkiNote => ({ guid: '', type: '', deck: '', tags: '', html: false, fields });
  const notes: AnkiNote[] = [];
  let fence = '', question = '';
  for (const line of content.split(/\r?\n/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (marker) {
      if (!fence) fence = marker[1]; else if (marker[1].startsWith(fence) && !marker[2].trim()) fence = '';
      question = '';
      continue;
    }
    if (fence || !line.trim()) continue;
    const answer = /^\s*A:\s+(\S.*)$/.exec(line)?.[1];
    if (question && answer) notes.push(note([{ name: '', value: question }, { name: '', value: answer }]));
    question = /^\s*Q:\s+(\S.*)$/.exec(line)?.[1] ?? '';
    if (/^(?: {4}|\t)|`|\\\{\{/.test(line) || !line.includes('{{hide:')) continue;
    let n = 0;
    const text = line.trim().replace(/\{\{hide:([^{}]*)\}\}/g, (whole, inner: string) => {
      const parts = inner.split('|').map(part => part.trim());
      return parts.length > 2 || parts.some(part => !part || part.includes('::')) ? whole : `{{c${++n}::${parts.join('::')}}}`;
    });
    if (n && !text.includes('{{hide:')) notes.push(note([{ name: '', value: text }]));
  }
  for (const table of tables) {
    if (table.header.length < 2) continue;
    for (const row of table.rows) notes.push(note(table.header.map((name, i) => ({ name, value: (row[i] ?? '').replace(/\\\|/g, '|') }))));
  }
  return notes;
}
