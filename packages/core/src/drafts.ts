// New cards: draft templates, Zettel ID proposals, frontmatter edits and creating card files.
// Port of drafts.rs and folders.rs. Edits return UTF-16 offsets for CodeMirror.
import { ExistsError, visible } from './fs.ts';
import { authoredTitle, cardId, folded, HEADER, label, legacyFilenameId, OPENING, positionedTags, tags, validNumber } from './text.ts';
import { withFilenamePolicy } from './filename-policy.ts';
import { MANUSCRIPT_ROOT } from './fs.ts';
import { describe, isManuscript, isManuscriptFolder, isSourceCard, requireAll, type Card, type Vault } from './vault.ts';

export type DraftKind = 'research' | 'zettel' | 'quick' | 'manuscript';
export type CardTemplate = 'idea' | 'reading' | 'index';

export interface MetadataEdit { from: number; to: number; insert: string }

export class InputError extends Error {}

const CLOSING = /^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/gm;
const CARD_ID = /^card_id:[ \t]*(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^#\r\n]+))[ \t]*(?:#[^\r\n]*)?\r?$/m;
const CARD_ID_FIELD = /^card_id:[^\r\n]*/m;
const CARD_TYPE = /^card_type:[^\r\n]*/m;
const DATE_FILE = /^[0-9]{2}-[0-9]{2}-[0-9]{2}(?:[ _-]|$)/;
const DATE_BASE = /^([0-9]{2}-[0-9]{2}-[0-9]{2}(?:-[0-9]{4})?)(?:-[0-9]{2,})?(?:[a-zA-Z]+[0-9]*)*$/;
const FILE_ID = /^([0-9]+(?:[a-z]+[0-9]*)*)(?:[ _-]|$)/i;
const LUHMANN_ROOT = /^([0-9]{1,6})(?:[/,][0-9]+)?(?:[a-z]+[0-9]*)*(?:[/,][0-9a-z]+)*$/i;
const ORIENTATION = /^orientation:[^\r\n]*/im;
const COLOR = /^color:[^\r\n]*/m;
const UID = /^uid:[^\r\n]*/m;
const INDEX = /^cardify_index:[^\r\n]*/m;

export const DRAFT_TEMPLATES: Record<DraftKind, string> = {
  research: '# \n\n## Quotation\n\n> \n\n## Response\n\n',
  zettel: '# \n\n\n\n## Related cards\n\n',
  quick: '# ',
  manuscript: '',
};

export const CARD_TEMPLATES: Record<CardTemplate, { kind: DraftKind; markdown: string }> = {
  idea: { kind: 'zettel', markdown: '# Idea\n\n\n\n## Related cards\n\n' },
  reading: { kind: 'research', markdown: '# Reading note\n\n## Quotation or summary\n\n\n\n## My response\n\n\n\nSource: \n\n## Related cards\n\n' },
  index: { kind: 'quick', markdown: '# Index\n\n\n\n## Related cards\n\n- ' },
};

export const FOLDERS: Record<DraftKind, string> = {
  research: 'Research', zettel: 'Zettel', quick: 'Quick', manuscript: MANUSCRIPT_ROOT,
};

export function draftKind(value: string): DraftKind {
  if (value in FOLDERS) return value as DraftKind;
  throw new Error('Choose a card type.');
}

export function cardTemplate(value: string): CardTemplate {
  if (value in CARD_TEMPLATES) return value as CardTemplate;
  throw new Error('Choose a card template.');
}

export function templateDefaults(): Record<string, string> {
  return {
    quick: DRAFT_TEMPLATES.quick, research: DRAFT_TEMPLATES.research, zettel: DRAFT_TEMPLATES.zettel,
    idea: CARD_TEMPLATES.idea.markdown, reading: CARD_TEMPLATES.reading.markdown, index: CARD_TEMPLATES.index.markdown,
  };
}

// ---- frontmatter ----

function validateNumber(number: string) {
  if (!validNumber(number)) throw new Error('Enter a Zettel ID such as 21/3a, 02-12-26 or 02-12-26-0945.');
}

const dateBase = (number: string) => DATE_BASE.exec(number)?.[1] ?? null;

/** The span of `field` in the frontmatter, or an empty span before the closing line; null without frontmatter. */
export function fieldRange(text: string, field: RegExp): [number, number] | null {
  const opening = OPENING.exec(text);
  if (!opening) return null;
  const header = HEADER.exec(text);
  if (!header) throw new Error('Close the card frontmatter before saving it.');
  const metadata = header[0];
  const found = field.exec(metadata);
  if (found) return [found.index, found.index + found[0].length - (found[0].endsWith('\r') ? 1 : 0)];
  CLOSING.lastIndex = opening[0].length;
  const closing = CLOSING.exec(metadata)!;
  return [closing.index, closing.index];
}

function frontmatterChange(text: string, field: RegExp, line: string | null): [[number, number], string] | null {
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const range = fieldRange(text, field);
  if (range && line !== null) return [range, range[0] === range[1] ? line + newline : line];
  if (range && line === null) {
    if (range[0] === range[1]) return null;
    const next = text.indexOf('\n', range[1]);
    return [[range[0], next < 0 ? range[1] : next + 1], ''];
  }
  if (line === null) return null;
  const index = text.startsWith('﻿') ? 1 : 0;
  return [[index, index], `---${newline}${line}${newline}---${newline}`];
}

const toEdit = (change: [[number, number], string] | null): MetadataEdit | null =>
  change && { from: change[0][0], to: change[0][1], insert: change[1] };

export function setField(text: string, field: RegExp, line: string): string {
  const change = frontmatterChange(text, field, line);
  return change ? text.slice(0, change[0][0]) + change[1] + text.slice(change[0][1]) : text;
}

// Only record an override when the existing path and metadata would imply another kind.
export function keepKind(id: string, text: string, kind: string): string {
  if (describe(id, text, null).kind === kind) return text;
  return setField(text, /^notebauer_kind:[^\r\n]*/m, `notebauer_kind: ${kind}`);
}

function numberIn(text: string): string | null {
  const header = HEADER.exec(text);
  const value = header && CARD_ID.exec(header[0]);
  return value ? (value[1] ?? value[2] ?? value[3]).trim() : null;
}

export function cardNumberEdit(text: string, number: string): MetadataEdit | null {
  number = number.trim();
  validateNumber(number);
  if (numberIn(text) === number) return null;
  return toEdit(frontmatterChange(text, CARD_ID_FIELD, `card_id: "${number}"`));
}

export function orientationEdit(text: string, portrait: boolean): MetadataEdit {
  return toEdit(frontmatterChange(text, ORIENTATION, `orientation: ${portrait ? 'portrait' : 'landscape'}`))!;
}

/** How a flashcard is asked: front and back (needs no line), both ways, or by typing the answer. */
export function flashcardEdit(text: string, type: string): MetadataEdit | null {
  if (!['basic', 'reverse', 'typed'].includes(type)) throw new Error('Choose how the flashcard is asked.');
  return toEdit(frontmatterChange(text, /^flashcard:[^\r\n]*/m, type === 'basic' ? null : `flashcard: ${type}`));
}

export function colorEdit(text: string, color: string | null): MetadataEdit | null {
  let line: string | null = null;
  if (color != null) {
    const name = label(color);
    if (!name) throw new Error('Choose a card colour.');
    line = `color: ${name}`;
  }
  return toEdit(frontmatterChange(text, COLOR, line));
}

export function themeEdit(text: string, theme: string): MetadataEdit | null {
  const trimmed = theme.trim();
  const name = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
  const token = `#${name}`;
  if (tags(token)[0] !== name) throw new Error('Enter one tag starting with a letter.');
  const start = HEADER.exec(text)?.[0].length ?? 0;
  if (tags(text).some(tag => folded(tag) === folded(name))) return null;
  const first = positionedTags(text.slice(start))[0];
  if (first) {
    const index = start + first[0];
    return { from: index, to: index, insert: `${token} ` };
  }
  const end = text.trimEnd().length;
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const separator = end === 0 ? '' : newline.repeat(2);
  const ending = text.endsWith('\n') ? newline : '';
  return { from: end, to: text.length, insert: `${separator}${token}${ending}` };
}

export function removeTagEdit(text: string, name: string): MetadataEdit | null {
  const wanted = folded(name.trim().replace(/^#+/, ''));
  const body = HEADER.exec(text)?.[0].length ?? 0;
  const removals = positionedTags(text.slice(body)).filter(([, tag]) => folded(tag) === wanted).map(([offset, tag]) => {
    const start = body + offset;
    const end = start + tag.length + 1;
    return [start, end + (text[end] === ' ' ? 1 : 0)] as const;
  });
  if (!removals.length) return null;
  const from = removals[0][0], to = removals.at(-1)![1];
  let updated = text.slice(from, to);
  for (const [start, end] of [...removals].reverse()) updated = updated.slice(0, start - from) + updated.slice(end - from);
  return { from, to, insert: updated };
}

// ---- titles and numbers ----

export function cleanTitle(title: string): string {
  const cleaned = [...title].map(ch => (/\p{Cc}/u.test(ch) || '/:\\[]|#^"<>?*'.includes(ch) ? ' ' : ch)).join('');
  let filename = '';
  let bytes = 0;
  const encoder = new TextEncoder();
  for (const ch of [...cleaned.split(/\s+/).filter(Boolean).join(' ').replace(/^[ .]+|[ .]+$/g, '')].slice(0, 120)) {
    const size = encoder.encode(ch).length;
    if (bytes + size > 220) break;
    filename += ch;
    bytes += size;
  }
  filename = filename.replace(/[ .]+$/, '');
  const device = (filename.split('.')[0] ?? '').trimEnd().toLowerCase();
  const numbered = (prefix: string) => device.startsWith(prefix) && ['1', '2', '3', '4', '5', '6', '7', '8', '9', '¹', '²', '³'].includes(device.slice(prefix.length));
  return ['con', 'prn', 'aux', 'nul'].includes(device) || numbered('com') || numbered('lpt') ? `Card ${filename}` : filename;
}

export function suggestedCardName(text: string): string {
  const title = authoredTitle(text, false);
  const stem = title ? cleanTitle(title) : '';
  return `${stem || 'Untitled'}.md`;
}

export function nextTimestamp(base: string, used: Set<string>): string {
  if (!used.has(base)) return base;
  for (let count = 2; ; count++) {
    const id = `${base}-${String(count).padStart(2, '0')}`;
    if (!used.has(id)) return id;
  }
}

/** The next child (or continuation) of `parent` that isn't used. `used` is lowercased. */
export function nextRelatedNumber(used: Set<string>, parent: string, continuation: boolean): string {
  parent = parent.trim();
  if (parent.length > 100 || !/^[A-Za-z0-9/,-]*$/.test(parent)) throw new Error('Enter a parent card ID such as 21/3.');
  if (!parent) throw new Error('Enter a parent card ID.');
  const last = parent.at(-1)!;
  const isDigit = (ch: string) => ch >= '0' && ch <= '9';
  const isAlpha = (ch: string) => /[A-Za-z]/.test(ch);
  if (continuation) {
    if (dateBase(parent) === parent) return nextTimestamp(parent, used);
    const numeric = isDigit(last);
    let split = parent.length;
    while (split > 0 && (numeric ? isDigit(parent[split - 1]) : isAlpha(parent[split - 1]))) split--;
    const prefix = parent.slice(0, split), suffix = parent.slice(split);
    const upper = !numeric && suffix === suffix.toUpperCase();
    const [start, end, extra] = numeric ? ['0', '9', '1'] : ['a', 'z', 'a'];
    let next = [...suffix.toLowerCase()];
    for (;;) {
      let index = -1;
      for (let i = next.length - 1; i >= 0; i--) if (next[i] < end) { index = i; break; }
      if (index >= 0) {
        next[index] = String.fromCharCode(next[index].charCodeAt(0) + 1);
        for (let i = index + 1; i < next.length; i++) next[i] = start;
      } else {
        next = [extra, ...next.map(() => start)];
      }
      const tail = next.join('');
      const candidate = prefix + (upper ? tail.toUpperCase() : tail);
      validateNumber(candidate);
      if (!used.has(candidate.toLowerCase())) return candidate;
    }
  }
  if (parent.length <= 6 && /^[0-9]+$/.test(parent)) {
    const prefix = `${parent}/`;
    let greatest = 0;
    for (const id of used) {
      if (!id.startsWith(prefix)) continue;
      const digits = /^[0-9]*/.exec(id.slice(prefix.length))![0];
      if (digits) greatest = Math.max(greatest, Number(digits));
    }
    return `${prefix}${greatest + 1}`;
  }
  for (let number = 1; ; number++) {
    let candidate: string;
    if (isAlpha(last)) candidate = `${parent}${number}`;
    else {
      let index = number;
      let letters = '';
      while (index > 0) {
        index -= 1;
        letters = String.fromCharCode(97 + (index % 26)) + letters;
        index = Math.floor(index / 26);
      }
      candidate = `${parent}${isDigit(last) ? '' : '-'}${letters}`;
    }
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

export function newUid(): string {
  const random = crypto.getRandomValues(new Uint8Array(8));
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  return [...random].map(byte => chars[byte % chars.length]).join('');
}

const stem = (path: string) => {
  const name = path.split('/').pop() ?? path;
  const dot = name.lastIndexOf('.');
  return dot < 0 ? name : name.slice(0, dot);
};

// ---- vault operations ----

export class Drafts {
  readonly vault: Vault;
  constructor(vault: Vault) { this.vault = vault; }

  /** Card IDs in use, lowercased, ignoring `except` and manuscripts. */
  async usedNumbers(except?: string): Promise<Set<string>> {
    const used = new Set<string>();
    const { texts } = await this.vault.listWithFolders();
    for (const [path, text] of texts) {
      if (path === except || isManuscript(path)) continue;
      const id = numberIn(text) ?? legacyFilenameId(stem(path));
      if (id) used.add(id.toLowerCase());
    }
    return used;
  }

  async checkNumber(number: string, except?: string) {
    validateNumber(number);
    if ((await this.usedNumbers(except)).has(number.toLowerCase())) throw new Error(`Zettel ID ${number} is already in use.`);
  }

  private async nextZettel(): Promise<number> {
    let greatest = 0;
    const { texts } = requireAll(await this.vault.listWithFolders());
    for (const [path, text] of texts) {
      if (isManuscript(path)) continue;
      const name = path.split('/').pop()!;
      const id = numberIn(text) ?? (DATE_FILE.test(name) ? null : FILE_ID.exec(name.slice(0, -3))?.[1] ?? null);
      const root = id ? LUHMANN_ROOT.exec(id)?.[1] : undefined;
      if (root) greatest = Math.max(greatest, Number(root));
    }
    if (greatest >= 999_999) throw new Error('No more top-level card numbers are available.');
    return greatest + 1;
  }

  async proposeNumber(parent: string | null, continuation: boolean, timestamp: string | null): Promise<string> {
    if (parent != null) {
      validateNumber(parent);
      return nextRelatedNumber(await this.usedNumbers(), parent, continuation);
    }
    if (timestamp == null) return String(await this.nextZettel());
    if (dateBase(timestamp) !== timestamp) throw new Error('Choose a timestamp such as 02-12-26 or 02-12-26-0945.');
    return nextTimestamp(timestamp, await this.usedNumbers());
  }

  async beginDraft(kind: DraftKind, portrait: boolean, parent: string | null = null, continuation = false, timestamp: string | null = null): Promise<string> {
    if (kind === 'manuscript') return DRAFT_TEMPLATES.manuscript;
    const number = kind === 'zettel' ? `card_id: "${await this.proposeNumber(parent, continuation, timestamp)}"\n` : '';
    return `---\nuid: ${newUid()}\norientation: ${portrait ? 'portrait' : 'landscape'}\n${number}---\n${DRAFT_TEMPLATES[kind]}`;
  }

  async beginTemplate(template: CardTemplate, portrait: boolean, timestamp: string | null = null): Promise<string> {
    const { kind, markdown } = CARD_TEMPLATES[template];
    const draft = await this.beginDraft(kind, portrait, null, false, timestamp);
    let text = draft.slice(0, HEADER.exec(draft)![0].length) + markdown;
    if (template === 'index') text = setField(text, INDEX, 'cardify_index: true');
    return text;
  }

  async autoNumberEdit(text: string, timestamp: string | null): Promise<MetadataEdit | null> {
    if (numberIn(text) !== null) return null;
    return cardNumberEdit(text, await this.proposeNumber(null, false, timestamp));
  }

  /** Converts a draft to another kind: adds a uid, a Zettel ID and the kind's missing sections. */
  async changeCardType(kind: DraftKind, original: string, parent: string | null, timestamp: string | null = null): Promise<string> {
    if (kind === 'manuscript' || (parent != null && kind !== 'zettel')) throw new Error('Choose a valid card type.');
    fieldRange(original, UID);
    let text = original;
    if (describe('', original, null).uid === null) text = setField(text, UID, `uid: ${newUid()}`);
    if (kind === 'zettel') {
      const current = cardId(text);
      if (parent != null || !(current && validNumber(current))) {
        text = setField(text, CARD_ID_FIELD, `card_id: "${await this.proposeNumber(parent, false, timestamp)}"`);
      }
    }
    const newline = text.includes('\r\n') ? '\r\n' : '\n';
    const sections: string[] = [];
    for (const section of DRAFT_TEMPLATES[kind].split('\n## ').slice(1)) {
      const title = folded(`## ${section.split('\n')[0]}`);
      if (text.split(/\r?\n/).some(line => folded(line.trim()) === title)) continue;
      sections.push(`## ${section.replace(/\n+$/, '').replaceAll('\n', newline)}`);
    }
    if (sections.length) text = text.replace(/[\r\n]+$/, '') + newline.repeat(2) + sections.join(newline.repeat(2)) + newline;
    return text;
  }

  /** Creates the card file from a draft. Throws InputError when the draft has no title yet. */
  async createCard(kind: DraftKind, draft: string, folder: string | null = null,
    zettel: { parent?: string | null; continuation?: boolean; proposed?: string | null } = {}): Promise<{ card: Card; text: string }> {
    let text = draft;
    const title = authoredTitle(text, kind === 'manuscript');
    if (!title) throw new InputError('Enter a title or some text before saving.');
    let name = cleanTitle(title);
    if (!name) throw new Error('The title needs a character allowed in a file name.');
    if (kind === 'zettel') {
      const requested = cardId(text);
      const proposed = zettel.proposed ?? null;
      let number: string;
      if (proposed != null && requested != null && requested !== proposed) {
        await this.checkNumber(requested);
        number = requested;
      } else {
        const base = proposed ?? requested;
        number = await this.proposeNumber(zettel.parent ?? null, Boolean(zettel.continuation), base ? dateBase(base) : null);
      }
      text = setField(text, CARD_ID_FIELD, `card_id: "${number}"`);
      name = `${number.replace(/[/,]/g, '-')}-${name}`;
    }
    const top = folder?.split('/')[0].toLowerCase();
    if (kind === 'research' && folder != null && top !== 'research') text = setField(text, CARD_TYPE, 'card_type: research');
    if (kind === 'zettel' && folder != null && top !== 'zettel') text = setField(text, CARD_TYPE, 'card_type: zettel');
    const place = `${folder}/${name}.md`;
    if (folder != null && !(kind === 'quick' && isSourceCard(place, text))) text = keepKind(place, text, kind);
    // A new card's filename follows its title (Swift's CardStore: new files are "automatic").
    if (kind !== 'manuscript') text = withFilenamePolicy(text, 'automatic');
    const card = await this.publish(folder ?? FOLDERS[kind], name, text, folder == null, false);
    return { card, text };
  }

  /** Writes a new card named `name`.md (or "name 2".md...) in `directory`. */
  async publish(directory: string, name: string, text: string, createFolders: boolean, exactName: boolean): Promise<Card> {
    const fs = this.vault.fs;
    const parts = directory ? directory.split('/') : [];
    for (let i = 0; i < parts.length; i++) {
      if (!visible(parts[i]) || parts[i] === '..') throw new Error('Invalid vault folder.');
      const path = parts.slice(0, i + 1).join('/');
      let info = await fs.stat(path);
      if (!info && createFolders) { await fs.mkdir(path); info = await fs.stat(path); }
      if (info?.kind !== 'directory') throw new Error('The card folder must be inside the vault.');
    }
    for (let suffix = 1; ; suffix++) {
      const file = suffix === 1 ? `${name}.md` : `${name} ${suffix}.md`;
      const id = directory ? `${directory}/${file}` : file;
      try {
        await fs.writeText(id, text, { createOnly: true });
      } catch (error) {
        if (error instanceof ExistsError && !exactName) continue;
        throw error;
      }
      return this.vault.describeFile(id, text);
    }
  }

  async openOrCreateLinkedQuickCard(title: string): Promise<Card> {
    title = title.trim();
    const name = cleanTitle(title);
    if (!name || /\p{Cc}/u.test(title)) throw new InputError('This link has no valid card title.');
    const folder = FOLDERS.quick;
    try {
      return await this.publish(folder, name, `---\nuid: ${newUid()}\n---\n# ${title}\n\n`, true, true);
    } catch (error) {
      if (!(error instanceof ExistsError)) throw error;
      const id = `${folder}/${name}.md`;
      return this.vault.describeFile(id, await this.vault.read(id));
    }
  }

  async saveManuscriptCopy(id: string | null, text: string): Promise<Card> {
    let folder = FOLDERS.manuscript, name = 'Untitled exposition';
    if (id != null) {
      const slash = id.lastIndexOf('/');
      const filename = id.slice(slash + 1);
      const dot = filename.lastIndexOf('.');
      folder = id.slice(0, Math.max(slash, 0));
      const prefix = folder.toLowerCase();
      if (slash < 0 || dot < 0 || !isManuscriptFolder(folder)
        || !visible(filename) || filename.slice(dot + 1).toLowerCase() !== 'md') throw new Error('Invalid exposition path.');
      name = filename.slice(0, dot);
    }
    return this.publish(folder, `${cleanTitle(name)} (copy)`, text, true, false);
  }

  /** A card's other version, kept beside it: its own uid, no number of its own, and "(copy)" in its name and title. */
  async saveCopy(id: string, text: string): Promise<{ card: Card; text: string }> {
    if (isManuscript(id)) return { card: await this.saveManuscriptCopy(id, text), text };
    const slash = id.lastIndexOf('/');
    let copy = text;
    const header = HEADER.exec(copy)?.[0] ?? '';
    if (UID.test(header)) copy = setField(copy, UID, `uid: ${newUid()}`);
    const top = HEADER.exec(copy)?.[0] ?? '';
    copy = top.replace(/^card_id:[^\r\n]*\r?\n/m, '') + copy.slice(top.length).replace(/^(#[ \t]+\S[^\r\n]*?)[ \t]*$/m, '$1 (copy)');
    copy = withFilenamePolicy(copy, 'explicit');
    return { card: await this.publish(id.slice(0, Math.max(slash, 0)), `${cleanTitle(stem(id))} (copy)`, copy, true, false), text: copy };
  }

  private async folderExists(path: string) {
    if (!path) return true;
    for (const part of path.split('/')) if (!visible(part) || part === '..') throw new InputError('Invalid vault folder path.');
    const info = await this.vault.fs.stat(path);
    if (info && info.kind !== 'directory') throw new InputError('Invalid vault folder path.');
    return info !== null;
  }

  async createFolder(parent: string, name: string): Promise<string> {
    name = cleanTitle(name).trim();
    if (!name || !visible(name) || name === '..') throw new InputError('Enter a folder name.');
    if (!(await this.folderExists(parent))) throw new InputError('Invalid vault folder path.');
    const path = parent ? `${parent}/${name}` : name;
    if (await this.vault.fs.stat(path)) throw new Error(`A folder named ${name} already exists there.`);
    await this.vault.fs.mkdir(path);
    return path;
  }

  async createManuscriptFolder(parent: string, name: string): Promise<string> {
    if (!isManuscriptFolder(parent)) throw new InputError('Choose a folder in Manuscripts.');
    if (parent.toLowerCase() === FOLDERS.manuscript.toLowerCase() && !(await this.folderExists(parent))) {
      await this.createFolder('', parent);
    }
    return this.createFolder(parent, name);
  }
}
