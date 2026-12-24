// Files dropped in from outside the vault (Finder): Swift's VaultImport.plan (VaultImport.swift),
// ported from vault-core/src/import.rs. Notes move into the chosen folder (.txt becomes .md), folders whole;
// attachments (PDF, EPUB, images) are copied into Attachments, so the file in Finder stays. App bundles and other files stay
// where they are; files already inside the vault are not moved (the app links them).
//
// Only the platform can reach files outside the vault, so this plans the move (kinds, free names,
// the message) and the platform carries it out, confined to the vault.
import { checkPath, type FileSystem } from './fs.ts';

export const ATTACHMENTS = 'Attachments';
const NOTES = ['md', 'markdown', 'txt'];
const ATTACHMENT_TYPES = ['pdf', 'epub', 'png', 'jpg', 'jpeg', 'gif', 'heic', 'tif', 'tiff', 'webp', 'svg'];
const BUNDLES = ['app', 'bundle', 'pkg', 'framework'];

export type ImportKind = 'note' | 'attachment' | 'folder';

/** A dropped item as the platform sees it; `inside` is its vault path when it is already in the vault. */
export interface Dropped { path: string; directory: boolean; inside: string | null }
export interface Imported { from: string; to: string; kind: ImportKind }
export interface ImportPlan { imported: Imported[]; skipped: string[]; inside: string[] }

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? '';
const splitExtension = (name: string) => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? [name.slice(0, dot), name.slice(dot + 1)] : [name, ''];
};

export function importKind(name: string, directory: boolean): ImportKind | null {
  const extension = splitExtension(name)[1].toLowerCase();
  if (directory) return BUNDLES.includes(extension) ? null : 'folder';
  if (NOTES.includes(extension)) return 'note';
  if (ATTACHMENT_TYPES.includes(extension)) return 'attachment';
  return null;
}

/** Plans where each dropped item goes: the first free name, "base.ext" then "base 2.ext"… */
export async function planImport(fs: FileSystem, dropped: Dropped[], folder: string): Promise<ImportPlan> {
  if (folder) checkPath(folder, 'Choose a folder inside the vault.');
  const plan: ImportPlan = { imported: [], skipped: [], inside: [] };
  const taken: string[] = [];
  const free = async (into: string, base: string, extension: string) => {
    for (let number = 1; ; number++) {
      const stem = number === 1 ? base : `${base} ${number}`;
      const name = extension ? `${stem}.${extension}` : stem;
      const candidate = into ? `${into}/${name}` : name;
      if (!taken.includes(candidate.toLowerCase()) && !(await fs.stat(candidate))) return candidate;
    }
  };
  for (const item of dropped) {
    const name = baseName(item.path);
    if (item.inside != null) { plan.inside.push(item.inside); continue; }
    const kind = importKind(name, item.directory);
    if (!kind) { plan.skipped.push(name); continue; }
    const [stem, extension] = splitExtension(name);
    const to = kind === 'folder' ? await free(folder, name, '')
      : kind === 'note' ? await free(folder, stem || 'Untitled', 'md')
      : await free(ATTACHMENTS, stem || 'Untitled', extension);
    taken.push(to.toLowerCase());
    plan.imported.push({ from: item.path, to, kind });
  }
  return plan;
}

/** "Moved 2 notes into Notebauer. Copied 1 attachment to Attachments." and what stayed. */
export function importMessage(imported: Imported[], skipped: string[]): string {
  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const parts: string[] = [];
  for (const [kind, word] of [['note', 'note'], ['folder', 'folder']] as const) {
    const n = imported.filter(item => item.kind === kind).length;
    if (n) parts.push(count(n, word));
  }
  let text = parts.length ? `Moved ${parts.join(', ')} into Notebauer.` : '';
  const copied = imported.filter(item => item.kind === 'attachment').length;
  if (copied) text += `${text ? ' ' : ''}Copied ${count(copied, 'attachment')} to Attachments.`;
  if (skipped.length) {
    const names = skipped.slice(0, 3).join(', ') + (skipped.length > 3 ? '…' : '');
    text += `${text ? ' ' : ''}Left in place (only notes, folders, PDFs and images can be dropped in): ${names}.`;
  }
  return text;
}
