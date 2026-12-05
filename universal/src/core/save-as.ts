// Save As inside the vault: write the editor's text to a chosen Markdown file, keeping the chosen
// filename from then on. Refuses to overwrite an original that changed on disk, and a card ID
// another card already uses. Port of save_as.rs.
import { checkPath, ExistsError, visible } from './fs.ts';
import { setField } from './drafts.ts';
import { cardId, filenameIds } from './text.ts';
import type { Vault } from './vault.ts';

const FILENAME_POLICY = /^kaster_filename:[^\r\n]*/m;

export const explicitFilename = (text: string) => setField(text, FILENAME_POLICY, 'kaster_filename: explicit');

/** Writes `text` to `target`, a vault path. `original` is the source card's text when the target
 * is the card being edited. Returns what was written. */
export async function saveAs(vault: Vault, target: string, original: string | null, text: string): Promise<string> {
  const name = target.split('/').pop() ?? '';
  if (!visible(name) || !name.toLowerCase().endsWith('.md')) throw new Error('Choose a Markdown filename.');
  checkPath(target, 'Choose a folder in the vault.');
  const previous = (await vault.fs.stat(target)) ? await vault.fs.readText(target) : null;
  if (original !== null && previous !== original) {
    throw new Error('The original changed on disk. Choose a different filename to preserve this draft.');
  }
  const id = cardId(text);
  if (id) {
    let before: string | null = null;
    try { before = original === null ? null : cardId(original); } catch { before = null; }
    if (before?.toLowerCase() !== id.toLowerCase()) await checkIds(vault, target, id.toLowerCase());
  }
  const output = explicitFilename(text);
  if (previous !== null) return vault.save(target, previous, output);
  try {
    await vault.fs.writeText(target, output, { createOnly: true });
  } catch (error) {
    if (error instanceof ExistsError) throw new Error(`${name} already exists there.`);
    throw error;
  }
  return output;
}

async function checkIds(vault: Vault, target: string, wanted: string) {
  const { texts } = await vault.listWithFolders();
  for (const [path, text] of texts) {
    if (path === target) continue;
    const name = path.split('/').pop() ?? path;
    const own = cardId(text);
    const claimed = [own, ...filenameIds(name.slice(0, -3), own !== null)];
    if (claimed.some(item => item?.toLowerCase() === wanted)) {
      throw new Error(`That card ID is already used by ${name}. Change the ID in Source before saving a copy.`);
    }
  }
}
