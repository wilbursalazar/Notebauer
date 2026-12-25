// Swift's AttachmentRename: renaming a PDF or EPUB in the vault moves the file, points every card's
// link to it at the new name (Markdown links, highlight page links and [[wiki]] links), and moves the
// Reader's record of its citation and highlights. A failure undoes every step. Port of attachment_rename.rs.
import type { Vault } from './vault.ts';
import { swiftJSON } from './swift-json.ts';
import { ExistsError, type FileSystem } from './fs.ts';
import { IMAGE_FORMATS } from './assets.ts';

const MARKDOWN = /\]\((<[^>\n]+>|[^)\s]+)((?:\s+"[^"\n]*")?)\)/g;
const WIKI = /\[\[([^\]|#\n]+)((?:[#|][^\]\n]*)?)\]\]/g;
export const READER_FILE = '.kaster-reader.json';

function decode(text: string): string {
  const bytes: number[] = [];
  const raw = new TextEncoder().encode(text);
  for (let index = 0; index < raw.length; index++) {
    if (raw[index] === 0x25 && index + 2 < raw.length) {
      const hex = String.fromCharCode(raw[index + 1], raw[index + 2]);
      if (/^[0-9a-fA-F]{2}$/.test(hex)) { bytes.push(parseInt(hex, 16)); index += 2; continue; }
    }
    bytes.push(raw[index]);
  }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes)); } catch { return text; }
}

/** Swift's linkCharacters: URL path characters without ( ) # ?. */
function encode(path: string): string {
  let out = '';
  for (const byte of new TextEncoder().encode(path)) {
    const char = String.fromCharCode(byte);
    out += /[A-Za-z0-9\-._~!$&'*+,;=:@/]/.test(char) && byte < 128 ? char : `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  return out;
}

/** "a/b/../c" → "a/c"; null when it climbs out of the vault. */
function normalize(path: string): string | null {
  const parts: string[] = [];
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') { if (!parts.length) return null; parts.pop(); } else parts.push(part);
  }
  return parts.join('/');
}

const folderOf = (id: string) => (id.includes('/') ? id.slice(0, id.lastIndexOf('/')) : '');
const fileName = (id: string) => id.split('/').pop() ?? id;

function relative(folder: string, file: string): string {
  const base = folder.split('/').filter(Boolean);
  const target = file.split('/');
  let common = 0;
  while (common < base.length && common + 1 < target.length && base[common] === target[common]) common++;
  return [...Array(base.length - common).fill('..'), ...target.slice(common)].join('/');
}

/** The card text with links to `old` pointing at `new` (vault paths), each in its own style. */
export function retargetAttachmentLinks(text: string, card: string, old: string, next: string): string {
  const replacements: Array<[number, number, string]> = [];
  for (const match of text.matchAll(MARKDOWN)) {
    const start = match.index + 2;
    let raw = match[1];
    const angled = raw.startsWith('<') && raw.endsWith('>');
    if (angled) raw = raw.slice(1, -1);
    if (raw.includes('://') || raw.startsWith('mailto:')) continue;
    const hash = raw.indexOf('#');
    const fragment = hash >= 0 ? raw.slice(hash + 1) : null;
    const path = decode(hash >= 0 ? raw.slice(0, hash) : raw);
    if (!path) continue;
    const fromRoot = path.startsWith('/');
    const joined = fromRoot ? path.slice(1) : `${folderOf(card)}/${path}`;
    if (normalize(joined) !== old) continue;
    let target = fromRoot ? `/${next}` : relative(folderOf(card), next);
    if (!angled) target = encode(target);
    if (fragment !== null) target = `${target}#${fragment}`;
    if (angled) target = `<${target}>`;
    replacements.push([start, start + match[1].length, target]);
  }
  for (const match of text.matchAll(WIKI)) {
    const start = match.index + 2;
    const name = match[1].trim();
    if (name.toLowerCase() === fileName(old).toLowerCase()) replacements.push([start, start + match[1].length, fileName(next)]);
    else if (name.toLowerCase() === old.toLowerCase()) replacements.push([start, start + match[1].length, next]);
  }
  let result = text;
  for (const [from, to, replacement] of replacements.sort((a, b) => b[0] - a[0])) result = result.slice(0, from) + replacement + result.slice(to);
  return result;
}

/** Renames the file `id` to `name` (its extension kept if left out) and updates every link to it
 * and its Reader record. Returns the new path and the cards updated, with their new text. */
export async function renameAttachment(vault: Vault, id: string, name: string): Promise<{ id: string; cards: Array<{ id: string; text: string }> }> {
  const outside = () => new Error('Only files inside your notes folder can be renamed here.');
  const old = normalize(id);
  if (!old) throw outside();
  if ((await vault.fs.stat(old))?.kind !== 'file') throw outside();
  let clean = name.trim().replace(/[/:]/g, '-');
  if (!clean || clean === '.' || clean === '..') throw new Error('Give the file a name.');
  const extension = old.includes('.') ? old.slice(old.lastIndexOf('.') + 1) : '';
  const given = clean.includes('.') ? clean.slice(clean.lastIndexOf('.') + 1).toLowerCase() : null;
  if (extension && given !== extension.toLowerCase()) clean = `${clean}.${extension}`;
  const next = folderOf(old) ? `${folderOf(old)}/${clean}` : clean;
  if (next === old) return { id: next, cards: [] };
  if (next.toLowerCase() !== old.toLowerCase() && await vault.fs.stat(next)) throw new Error(`There's already a file named “${clean}” there.`);

  const writes: Array<[string, string, string]> = [];
  for (const card of await vault.list()) {
    let text: string;
    try { text = await vault.read(card.id); } catch { continue; }
    const updated = retargetAttachmentLinks(text, card.id, old, next);
    if (updated !== text) writes.push([card.id, text, updated]);
  }
  let readerChange: [string, string] | null = null;
  if (await vault.fs.stat(READER_FILE)) {
    const before = await vault.fs.readText(READER_FILE);
    const settings = JSON.parse(before);
    const pdfs = settings?.pdfs;
    if (pdfs && typeof pdfs === 'object' && Object.hasOwn(pdfs, old)) {
      pdfs[next] = pdfs[old];
      delete pdfs[old];
      readerChange = [before, swiftJSON(settings)];
    }
  }

  await vault.fs.rename(old, next);
  const written: Array<[string, string, string]> = [];
  const undo = async () => {
    for (const [card, original, updated] of written.reverse()) await vault.save(card, updated, original).catch(() => {});
    await vault.fs.rename(next, old).catch(() => {});
  };
  try {
    for (const write of writes) { await vault.save(write[0], write[1], write[2]); written.push(write); }
    if (readerChange) {
      try {
        await vault.fs.writeText(READER_FILE, readerChange[1], { expected: readerChange[0] });
      } catch (error) {
        throw (error as Error).message?.includes('changed on disk') ? new Error("The Reader's records changed while renaming. Try again.") : error;
      }
    }
  } catch (error) {
    await undo();
    throw error;
  }
  return { id: next, cards: writes.map(([card, , updated]) => ({ id: card, text: updated })) };
}

// MARK: Images added from the editor's "/" menu

/**
 * Copies a picked image into Attachments as "<name>.<ext>" (or "<name> 2.<ext>"…, never replacing a
 * file) and returns its vault path. Names keep the file's own words; path characters are dropped.
 */
export async function saveImage(fs: FileSystem, picked: string, bytes: Uint8Array): Promise<string> {
  return save(fs, picked, bytes, ext => IMAGE_FORMATS.has(ext), 'an image Notebauer can show (PNG, JPEG, GIF, WebP or SVG)', 'Image');
}

/** Copies a PDF or book picked on this device into Attachments; its path in the vault. */
export async function saveReading(fs: FileSystem, picked: string, bytes: Uint8Array): Promise<string> {
  return save(fs, picked, bytes, ext => ext === 'pdf' || ext === 'epub', 'a PDF or an EPUB book', 'Book');
}

async function save(fs: FileSystem, picked: string, bytes: Uint8Array, takes: (ext: string) => boolean, what: string, unnamed: string): Promise<string> {
  const fileName = picked.split(/[\\/]/).pop() ?? '';
  const dot = fileName.lastIndexOf('.');
  const ext = dot > 0 ? fileName.slice(dot + 1).toLowerCase() : '';
  if (!takes(ext)) throw new Error(`${fileName} is not ${what}.`);
  const stem = fileName.slice(0, dot).replace(/[\\/:\u0000-\u001f]/g, ' ').replace(/^\.+/, '').trim() || unnamed;
  const info = await fs.stat('Attachments');
  if (!info) await fs.mkdir('Attachments');
  else if (info.kind !== 'directory') throw new Error('Attachments must be a folder inside the vault.');
  for (let number = 1; ; number++) {
    const path = `Attachments/${number === 1 ? stem : `${stem} ${number}`}.${ext}`;
    try {
      await fs.writeBytes(path, bytes, { createOnly: true });
      return path;
    } catch (error) {
      if (!(error instanceof ExistsError)) throw error;
      // The same file added again is the one already there.
      const there = await fs.readBytes(path).catch(() => null);
      if (there?.length === bytes.length && there.every((byte, i) => byte === bytes[i])) return path;
    }
  }
}

/** The Markdown that shows an image in a card: "![name](relative/path)", each segment percent-encoded. */
export function imageMarkdown(image: string, card: string): string {
  const label = fileName(image).replace(/\.[^.]+$/, '').replace(/[[\]]/g, '\\$&');
  const target = relative(folderOf(card), image).split('/').map(part => (part === '..' ? part : encodeURIComponent(part).replace(/[()]/g, mark => (mark === '(' ? '%28' : '%29')))).join('/');
  return `![${label}](${target})`;
}
