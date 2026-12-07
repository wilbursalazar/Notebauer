// The old keyword register (Register.md, one "- keyword: [[card]], [[card]]" line per subject) turned
// into index cards. Port of Swift's KeywordRegister.entries and NotebauerIndex.conversion/change:
// each register line becomes an index card in Index/, a subject that already has an index card gains
// the register's links, and Register.md then goes to the Trash.
import { cleanTitle, newUid, type Drafts } from './drafts.ts';
import { wikiLinks, type SearchIndex } from './search.ts';
import { addingLink } from './subjects.ts';
import type { Card, Vault } from './vault.ts';

export const REGISTER = 'Register.md';

export interface RegisterEntry { keyword: string; links: string[] }

// Swift sorts with localizedStandardCompare: numbers by value, case ignored.
const keywordOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** The entry on one line, or null when the line isn't one (KeywordRegister.entry). */
export function registerEntry(line: string): RegisterEntry | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('- ')) return null;
  const colon = trimmed.indexOf(':');
  if (colon < 0) return null;
  const keyword = trimmed.slice(2, Math.max(2, colon)).trim();
  if (!keyword || keyword.includes('[[')) return null;
  const links = [...trimmed.slice(colon + 1).matchAll(/(?<!!)\[\[([^\]\n]+)\]\]/g)].map(match => match[1]);
  return { keyword, links };
}

/** Every entry, A–Z by keyword. */
export function registerEntries(text: string): RegisterEntry[] {
  return text.split('\n').map(line => registerEntry(line.endsWith('\r') ? line.slice(0, -1) : line))
    .filter((entry): entry is RegisterEntry => entry !== null)
    .sort((a, b) => keywordOrder.compare(a.keyword, b.keyword));
}

const linkTarget = (link: string) => wikiLinks(`[[${link}]]`)[0]?.target ?? link.toLowerCase();

/** Adds `- [[link]]` unless the text already links to the same card (NotebauerIndex.adding). */
export function addingIndexLink(text: string, link: string): string {
  const target = linkTarget(link);
  return wikiLinks(text).some(existing => existing.target === target) ? text : addingLink(text, link);
}

/** A new index card for `subject` listing `links` (NotebauerIndex.markdown). */
export function indexCardMarkdown(subject: string, links: string[]): string {
  return `---\ncardify_index: true\nuid: ${newUid()}\n---\n# ${subject}\n\n${links.map(link => `- [[${link}]]\n`).join('')}`;
}

export interface RegisterPlan {
  /** Subjects that get a new index card in Index/. */
  creates: Array<{ subject: string; links: string[] }>;
  /** Subjects that already have an index card, which gains the register's links. */
  merges: Array<{ subject: string; id: string; original: string; text: string }>;
  /** Register.md as read, so converting can refuse if it changed since. */
  register: string;
}

/** What converting Register.md would do, or null when there is no register or nothing in it. */
export async function planRegister(vault: Vault, index: SearchIndex): Promise<RegisterPlan | null> {
  let register: string;
  try { register = await vault.read(REGISTER); } catch { return null; }
  const entries = registerEntries(register);
  if (!entries.length) return null;
  const creates: RegisterPlan['creates'] = [];
  const merges: RegisterPlan['merges'] = [];
  for (const entry of entries) {
    const existing = index.findIndexSubject(entry.keyword);
    if (existing) {
      const merging = merges.find(merge => merge.id === existing);
      const original = merging?.original ?? await vault.read(existing);
      const text = entry.links.reduce(addingIndexLink, merging?.text ?? original);
      if (merging) merging.text = text;
      else if (text !== original) merges.push({ subject: entry.keyword, id: existing, original, text });
      continue;
    }
    if (!cleanTitle(entry.keyword)) continue;
    creates.push({ subject: entry.keyword, links: entry.links });
  }
  return creates.length || merges.length ? { creates, merges, register } : null;
}

/**
 * Converts as planned: the new index cards, the extended ones (only if unchanged since planning),
 * then Register.md to the Trash. Refuses when Register.md changed after `expected` was read.
 * Unlike Swift's journaled change this is not undoable as one step; each write is checked.
 */
export async function convertRegister(vault: Vault, drafts: Drafts, index: SearchIndex, expected: string):
  Promise<{ created: Array<{ card: Card; text: string }>; merged: Array<{ card: Card; text: string }> }> {
  const plan = await planRegister(vault, index);
  if (!plan) throw new Error('The register has nothing left to convert.');
  if (plan.register !== expected) throw new Error('Register.md changed. Review the conversion again.');
  const created = [];
  for (const { subject, links } of plan.creates) {
    const text = indexCardMarkdown(subject, links);
    created.push({ card: await drafts.publish('Index', cleanTitle(subject), text, true, false), text });
  }
  const merged = [];
  for (const { id, original, text } of plan.merges) {
    const saved = await vault.save(id, original, text);
    merged.push({ card: await vault.describeFile(id, saved), text: saved });
  }
  await vault.fs.trash(REGISTER);
  return { created, merged };
}
