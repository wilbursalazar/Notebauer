// The Index: subject cards (cardify_index: true) listing links to the cards filed under them.
// Port of save_index_subject in subjects.rs.
import { cleanTitle, newUid, type Drafts } from './drafts.ts';
import { HEADER, isIndexSubject } from './text.ts';
import type { SearchIndex } from './search.ts';
import type { Card, Vault } from './vault.ts';

/** Adds `- [[link]]` after the subject's last list item, or at the end. */
export function addingLink(text: string, link: string): string {
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const start = HEADER.exec(text)?.[0].length ?? 0;
  let offset = start;
  let last: number | null = null;
  for (const line of text.slice(start).split(/(?<=\n)/)) {
    offset += line.length;
    if (line.trimStart().startsWith('- ')) last = offset;
  }
  if (last !== null) {
    const prefix = text.slice(0, last).endsWith('\n') ? '' : newline;
    return `${text.slice(0, last)}${prefix}- [[${link}]]${newline}${text.slice(last)}`;
  }
  return `${text.replace(/[\r\n]+$/, '')}${newline}${newline}- [[${link}]]${newline}`;
}

/** Files `entry` under the subject titled `title`: in `subject` when it exists (if it still
 * holds `expected`), otherwise in a new subject card in Index. */
export async function saveIndexSubject(vault: Vault, drafts: Drafts, index: SearchIndex,
  { title, entry, subject, expected }: { title: string; entry: string | null; subject: string | null; expected: string | null }): Promise<{ card: Card; text: string }> {
  const name = cleanTitle(title.trim());
  if (!name) throw new Error('Enter a subject name.');
  if (index.findIndexSubject(name) !== subject) throw new Error('The Index changed. Choose a subject again.');
  let link: string | null = null;
  if (entry) {
    link = index.indexReference(entry);
    if (/[\][#|\r\n]/.test(link)) throw new Error("This card's path cannot be used as a wiki link.");
  }
  if (subject) {
    const raw = await vault.read(subject);
    if (!isIndexSubject(raw) || (expected !== null && expected !== raw)) {
      throw new Error('The subject changed on disk. Reopen it before editing the Index.');
    }
    const text = link && entry && !index.linkTargets(subject, raw).includes(entry) ? addingLink(raw, link) : raw;
    const saved = await vault.save(subject, raw, text);
    return { card: await vault.describeFile(subject, saved), text: saved };
  }
  const text = `---\ncardify_index: true\nuid: ${newUid()}\n---\n# ${name}\n\n${link ? `- [[${link}]]\n` : ''}`;
  return { card: await drafts.publish('Index', name, text, true, false), text };
}
