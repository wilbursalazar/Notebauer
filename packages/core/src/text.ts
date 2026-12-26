// Card text parsing shared by every platform. Ported from tauri/vault-core (drafts.rs, save_as.rs,
// preview.rs, search.rs, subjects.rs); behaviour and tests follow the Rust originals.

export const OPENING = /^(?:﻿)?---[ \t]*(?:\r?\n|$)/;
export const HEADER = /^(?:﻿)?---[ \t]*\r?\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
export const LUHMANN_ROOT = /^([0-9]{1,6})(?:[/,][0-9]+)?(?:[a-z]+[0-9]*)*(?:[/,][0-9a-z]+)*$/i;
export const FILE_ID = /^([0-9]+(?:[a-z]+[0-9]*)*)(?:[ _-]|$)/i;
const DATE_BASE = /^([0-9]{2}-[0-9]{2}-[0-9]{2}(?:-[0-9]{4})?)(?:-[0-9]{2,})?(?:[a-zA-Z]+[0-9]*)*$/;
const DATE_ID = /^((?:[0-9]{12}|[0-9]{8}|[0-9]{2}-[0-9]{2}-[0-9]{2}(?:-[0-9]{4})?)(?:-[0-9]{2,})?(?:[A-Za-z]+[0-9]*)*)(?:[ _-]|$)/;
const DEBATE_ID = /^((?:AFF|NEG|DEF)-[0-9]+(?:[a-z]+[0-9]*)*(?:-(?:OB|EV|AR|RE|NT)-[0-9]+(?:[a-z]+[0-9]*)*)*)(?:[ _-]|$)/i;
const HEADING = /^#{1,6}(?:\s+|$)/;

/** Rust's str::lines: split on \n and drop one trailing \r per line; no final empty line. */
export function lines(text: string): string[] {
  if (!text) return [];
  const parts = text.split('\n');
  if (parts.at(-1) === '') parts.pop();
  return parts.map(line => (line.endsWith('\r') ? line.slice(0, -1) : line));
}

export function header(text: string): string | null {
  return HEADER.exec(text)?.[0] ?? null;
}

export function body(text: string): string {
  return text.slice(header(text)?.length ?? 0);
}

export function validNumber(number: string): boolean {
  return number.length <= 100 && (LUHMANN_ROOT.test(number) || DATE_BASE.test(number));
}

export function folded(text: string): string {
  return text.toLowerCase().normalize('NFC');
}

// ---- tags (search.rs) ----

const TAG = /#([A-Za-z][\p{L}\p{N}\p{M}_/-]*)/gu;
const PRECEDES_TAG = /[\p{L}\p{N}\p{M}_#&/\\]/u;
const LINK_TARGET = /\[\[[^\]\n]*\]\]|\]\([^\n)]*\)|<[A-Za-z][^>\n]*>/g;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const TICKS = /`+/g;

/** Body tags with their offsets, skipping code fences, code spans, links and indented code. */
export function positionedTags(text: string): Array<[number, string]> {
  const found: Array<[number, string]> = [];
  let fence: string | null = null;
  let offset = 0;
  for (const raw of text.split(/(?<=\n)/)) {
    const start = offset;
    offset += raw.length;
    const line = raw.replace(/[\r\n]+$/, '');
    if (fence !== null) {
      const marker = FENCE.exec(line)?.[1];
      if (marker && marker.startsWith(fence) && line.slice(line.indexOf(marker) + marker.length).replace(/^[ \t]+|[ \t]+$/g, '') === '') fence = null;
      continue;
    }
    const opening = FENCE.exec(line)?.[1];
    if (opening) { fence = opening; continue; }
    if (!line.includes('#') || line.startsWith('    ') || line.startsWith('\t')) continue;
    const ranges: Array<[number, number]> = [];
    for (const target of line.matchAll(LINK_TARGET)) ranges.push([target.index!, target.index! + target[0].length]);
    const ticks = [...line.matchAll(TICKS)].map(tick => [tick.index!, tick.index! + tick[0].length] as const);
    for (let i = 0; i < ticks.length; i++) {
      const open = ticks[i];
      const length = open[1] - open[0];
      const closeIndex = ticks.findIndex((tick, j) => j > i && tick[1] - tick[0] === length);
      if (closeIndex < 0) continue;
      ranges.push([open[0], ticks[closeIndex][1]]);
      while (i + 1 < ticks.length && ticks[i + 1][1] <= ticks[closeIndex][1]) i++;
    }
    for (const match of line.matchAll(TAG)) {
      const position = match.index!;
      if (ranges.some(([from, to]) => position >= from && position < to)) continue;
      const before = [...line.slice(0, position)].at(-1);
      if (before && PRECEDES_TAG.test(before)) continue;
      found.push([start + position, match[1]]);
    }
  }
  return found;
}

/** Distinct body tags in order, compared case- and normalization-insensitively. */
export function tags(text: string): string[] {
  const seen = new Set<string>();
  return positionedTags(body(text)).map(([, name]) => name).filter(name => {
    const key = folded(name);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// ---- titles and IDs (drafts.rs, save_as.rs) ----

/** A line the app writes to tie cards together: “Related: [[…]] — branches from this card.” */
export const isRelation = (line: string) => /^(?:[-*+] )?(?:Related: )?\[.+[\])] — (?:continues|branches from|develops) this card\.$/.test(line)
  || (line.startsWith('Related: ') && line.endsWith(' this card.'));

/** A line of nothing but #tags. */
export const isTagLine = (line: string) => line !== '' && line.split(/\s+/).every(word => word.startsWith('#') && tags(word).some(tag => tag.length + 1 === word.length));

export function authoredTitle(text: string, manuscript: boolean): string | null {
  let rest: string;
  if (OPENING.test(text)) {
    const found = header(text);
    if (found === null) return null;
    rest = text.slice(found.length);
  } else {
    rest = text.replace(/^﻿+/, '');
  }
  for (const raw of lines(rest)) {
    const line = raw.trim().replace(/ \^nb-[\w-]+$/, '');
    if (!line || (line.startsWith('<!--') && line.endsWith('-->')) || /^%%[^%]*%%$/.test(line)) continue;
    if (!manuscript && (isRelation(line) || isTagLine(line))) continue;
    if (!manuscript && ['## Quotation', '>', '## Response', '## Related cards', 'Author:', 'Year:'].includes(line)) continue;
    const heading = HEADING.exec(line);
    const title = heading ? line.slice(heading[0].length) : line;
    // A card that begins with a picture goes by the picture's name.
    if (title) return /^!\[([^\]]+)\]\([^)]*\)$/.exec(title)?.[1] ?? title;
  }
  return null;
}

/** The card_id frontmatter value. Throws when the field is malformed or repeated. */
export function cardId(text: string): string | null {
  if (!OPENING.test(text)) return null;
  const found = header(text);
  const fields = lines(found ?? text).filter(line => line.startsWith('card_id:')).map(line => line.slice('card_id:'.length));
  if (!fields.length) return null;
  const invalid = () => new Error('Could not read card_id metadata. Check its formatting before saving.');
  if (fields.length > 1 || found === null) throw invalid();
  const value = fields[0];
  let quote: string | null = null, previousSpace = true, escaped = false, end = value.length;
  for (let index = 0; index < value.length; index++) {
    const ch = value[index];
    if (escaped) escaped = false;
    else if (quote === '"' && ch === '\\') escaped = true;
    else if (quote === ch) quote = null;
    else if (quote === null) {
      if (ch === '#' && previousSpace) { end = index; break; }
      if (ch === '"' || ch === "'") quote = ch;
    }
    previousSpace = /\s/.test(ch);
  }
  const trimmed = value.slice(0, end).trim();
  let id: string;
  if (trimmed.startsWith('"')) {
    try { id = JSON.parse(trimmed); } catch { throw invalid(); }
    if (typeof id !== 'string') throw invalid();
  } else if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    id = trimmed.slice(1, -1).replaceAll("''", "'");
  } else id = trimmed;
  if ([...id].some(ch => ch === '\n' || ch === '\r' || (/[\t\f\v]/.test(ch)))) throw invalid();
  return id || null;
}

/** IDs a filename stem claims, as Swift checks them for clashes: a date or debate ID, and a
 * leading number only when the card has no card_id of its own. */
export function filenameIds(stem: string, hasCardId: boolean): string[] {
  const found = [DATE_ID.exec(stem)?.[1] ?? (hasCardId ? undefined : FILE_ID.exec(stem)?.[1]), DEBATE_ID.exec(stem)?.[1]];
  return found.filter((id): id is string => Boolean(id));
}

export function legacyFilenameId(name: string): string | null {
  for (const pattern of [DATE_ID, FILE_ID, DEBATE_ID]) {
    const match = pattern.exec(name);
    if (match?.[1]) return match[1];
  }
  return null;
}

// ---- list preview (preview.rs) ----

const SYMBOLS = /\[\^[^\]]+\]|==|~~|[*_>`]|^#+ |\[\[|\]\]|<!--[^>]*-->/g;
const LINKS = /\[([^\]]*)\]\([^)]*\)/g;
const HEADINGS = /#{1,6} /g;
export const LABELS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple'] as const;

const GREEK: Record<string, string> = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ',
  lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  infty: '∞', times: '×', cdot: '·', div: '÷', pm: '±', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', equiv: '≡', to: '→', rightarrow: '→', Rightarrow: '⇒',
  int: '∫', sum: '∑', prod: '∏', partial: '∂', nabla: '∇', in: '∈', subset: '⊂', cup: '∪', cap: '∩', forall: '∀', exists: '∃', emptyset: '∅', land: '∧', lor: '∨', neg: '¬', ldots: '…', dots: '…' };
const RAISED: Record<string, string> = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', n: 'ⁿ', i: 'ⁱ' };
const LOWERED: Record<string, string> = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', n: 'ₙ', i: 'ᵢ' };
const shifted = (text: string, table: Record<string, string>, mark: string) =>
  [...text].every(ch => table[ch]) ? [...text].map(ch => table[ch]).join('') : `${mark}${text.length > 1 ? `(${text})` : text}`;

/** An equation as one readable line for a list: `E = m c^2` → `E = m c²`, `\\frac{a}{b}` → `a/b`. */
export function plainMath(math: string): string {
  return math.replace(/\\(?:(?:left|right|displaystyle|quad)(?![a-zA-Z])|[,;!])/g, ' ')
    .replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '$1/$2').replace(/\\sqrt\s*\{([^{}]*)\}/g, '√($1)')
    .replace(/\\(?:text|mathrm|mathbf|mathbb|mathcal|operatorname)\s*\{([^{}]*)\}/g, '$1')
    .replace(/\\([a-zA-Z]+)/g, (_, name) => GREEK[name] ?? name)
    .replace(/\^\{([^{}]*)\}|\^\(([^()]*)\)|\^(\S)/g, (_, a, b, c) => shifted(a ?? b ?? c, RAISED, '^'))
    .replace(/_\{([^{}]*)\}|_\(([^()]*)\)|_(\S)/g, (_, a, b, c) => shifted(a ?? b ?? c, LOWERED, ''))
    .replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
}
const INLINE_MATH = /(?<![$\\\w])\$(?=[^\s$])([^$\n]+?)(?<=[^\s\\$])\$(?![$\w])/g;
/** Inline `$…$` read as plain words; prices ($5 and $10) are left alone, as in the editor. */
export const withPlainMath = (text: string): string => text.includes('$') ? text.replace(INLINE_MATH, (_, math) => plainMath(math)) : text;

export function previewText(text: string): string {
  const kept: string[] = [];
  let skippedTitle = false;
  let habits = false;
  let fence: string | null = null; // inside a code, Typst or $$ block: its source says nothing in a list
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (fence) { if (trimmed.startsWith(fence) || (fence === '$$' && trimmed.endsWith('$$'))) fence = null; continue; }
    const opening = /^(```|~~~|\$\$)/.exec(trimmed)?.[1];
    if (opening) { if (!trimmed.slice(opening.length).includes(opening)) fence = opening; else if (opening === '$$') kept.push(plainMath(trimmed.replace(/\$\$/g, ''))); continue; }
    // A habit tracker's row of days says nothing; each habit row gives just its name, not its ticks.
    if (/^\|\s*Habit\s*\|\s*Mon\s*\|\s*Tue\s*\|\s*Wed\s*\|\s*Thu\s*\|\s*Fri\s*\|\s*Sat\s*\|\s*Sun\s*\|$/.test(trimmed)) { habits = true; continue; }
    if (habits && !trimmed.startsWith('|')) habits = false;
    if (habits && !/^\|?[\s:|-]+\|[\s:|-]*$/.test(trimmed)) {
      const name = trimmed.replace(/^\|/, '').split(/(?<!\\)\|/)[0].trim().replace(/\\([\\|])/g, '$1');
      if (name) { kept.push(name); if (kept.length >= 4) break; }
      continue;
    }
    if (!skippedTitle && trimmed.startsWith('# ')) { skippedTitle = true; continue; }
    if (trimmed.startsWith('[^') && trimmed.includes(']:')) continue;
    // Block syntax says nothing in a one-line preview (new; Swift shows it): fences, $$, rules, a table's
    // separator row; pipes, list and to-do markers and callout tags go, keeping the words.
    if (/^(```|~~~|\$\$|-{3,}$|\*{3,}$|_{3,}$)/.test(trimmed) || /^\|?[\s:|-]+\|[\s:|-]*$/.test(trimmed) && trimmed.includes('-')) continue;
    // A flashcard's back marker becomes a dash; other %% comments and cloze markup keep only their words (1.0.19).
    if (/^%%\s*source\s*%%$/i.test(trimmed)) break;
    if (/^%%\s*back\s*%%$/i.test(trimmed)) { if (kept.length) kept.push('—'); continue; }
    const words = withPlainMath(trimmed)
      .replace(/ \^nb-[\w-]+$/, '').replace(/%%.*?%%/g, '').replace(/\{\{c\d+::(.*?)(?:::[^}]*)?\}\}/g, '$1')
      .replace(/^(>\s*)+/, '').replace(/^\[![\w-]+\][+-]?\s*/, '')
      .replace(/^([-*+]|\d{1,9}[.)])\s+(\[[ xX]\]\s+)?/, '')
      .replace(/^\|\s*|\s*\|$/g, '').replace(/\s*\|\s*/g, ' · ').replace(/(· )+·/g, '·').replace(/^[·\s]+|[·\s]+$/g, '');
    if (!words) continue;
    kept.push(words);
    if (kept.length >= 4) break;
  }
  const plain = kept.join(' ').replace(SYMBOLS, '').replace(LINKS, '$1').replace(HEADINGS, '').replace(/\s+/g, ' ').trim();
  return [...plain].slice(0, 220).join('');
}

export function label(value: string | null | undefined): string | null {
  const lower = value?.toLowerCase();
  return lower && (LABELS as readonly string[]).includes(lower) ? lower : null;
}

// ---- Index subjects (subjects.rs) ----

const KEY = /^(?:cardify_index|'cardify_index'|"cardify_index")[ \t]*:/;
const MAPPING = /^(?:[A-Za-z_][A-Za-z0-9_. -]*|'(?:[^']|'')+'|"(?:[^"\\]|\\.)+"):(?:[ \t]|$)/;
const TRUE = /^cardify_index[ \t]*:[ \t]*true[ \t]*(?:#.*)?$/i;

export function isIndexSubject(text: string): boolean {
  const found = header(text);
  if (found === null) return false;
  let indexed = false, mapping = false;
  for (const line of lines(found).slice(1)) {
    const value = line.trim();
    if (line.trimEnd() === '---' || line.trimEnd() === '...') break;
    if (!value || value.startsWith('#')) continue;
    if (line.startsWith(' ')) {
      if (!mapping || value === '---' || KEY.test(value)) return false;
      continue;
    }
    if (!MAPPING.test(line)) return false;
    mapping = true;
    if (KEY.test(line)) {
      if (indexed || !TRUE.test(line)) return false;
      indexed = true;
    }
  }
  return indexed;
}

/** A frontmatter value with matching quotes removed, as describe() reads it. */
export function metadata(text: string, key: string): string | null {
  const found = header(text);
  if (found === null) return null;
  const line = lines(found).find(line => line.startsWith(key));
  if (line === undefined) return null;
  let value = line.slice(key.length).trim();
  for (const quote of ['"', "'"]) {
    if (value.length >= 2 && value.startsWith(quote) && value.endsWith(quote)) { value = value.slice(1, -1); break; }
  }
  return value || null;
}
