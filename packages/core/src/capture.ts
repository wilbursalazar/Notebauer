// Web capture (Tauri's capture.rs): a clip sent by the browser extension becomes a Research card
// with a searchable PDF snapshot of the page in Attachments/Web Clips, cited in the Reader.
import { ExistsError, type FileSystem } from './fs.ts';
import { cleanTitle, type Drafts } from './drafts.ts';
import { updateReader } from './reader.ts';
import type { TypstJob } from './typeset.ts';
import type { Card } from './vault.ts';

export const MAX_CLIP = 512 * 1024;

export interface Clip {
  title: string; text: string; source: string; author: string; published: string; site: string;
  selection: boolean; pageText: string; headings: { text: string; level: number }[];
  /** Reviewed in the browser: `text` is Markdown, saved without asking again. */
  direct?: boolean;
  /** Then a flashcard is started from it. */
  make?: 'basic' | 'cloze';
  /** Keep a PDF of the page too. */
  pdf?: boolean;
}
export interface Snapshot { title: string; url: string; credit: string; paragraphs: { text: string; heading: number }[] }

const str = (value: unknown) => (typeof value === 'string' ? value : '');
const clip = (value: string, length: number) => [...value.trim()].slice(0, length).join('');

/** Checks and trims a clip; throws with the message the extension shows. */
export function validateClip(input: Partial<Clip>): Clip {
  let source: URL;
  try { source = new URL(str(input.source).trim()); } catch { throw new Error('Invalid source URL.'); }
  if (!['http:', 'https:'].includes(source.protocol) || !source.host || source.username || source.password) {
    throw new Error('Only web page URLs can be clipped.');
  }
  const result: Clip = {
    title: clip(str(input.title), 250), text: str(input.text), source: source.href, author: clip(str(input.author), 400),
    published: clip(str(input.published), 60), site: clip(str(input.site), 250), selection: Boolean(input.selection),
    pageText: str(input.pageText),
    headings: (Array.isArray(input.headings) ? input.headings : []).slice(0, 160).filter(heading =>
      str(heading?.text).trim() && Number.isInteger(heading.level) && heading.level >= 1 && heading.level <= 6
      && new TextEncoder().encode(heading.text).length <= 512).map(heading => ({ text: heading.text, level: heading.level })),
  };
  if (input.direct === true) {
    result.direct = true;
    if (input.make === 'basic' || input.make === 'cloze') result.make = input.make;
    if (input.pdf === true && result.pageText.trim()) result.pdf = true;
  }
  if (!result.text.trim() && !result.title) throw new Error('This page has no readable text or title.');
  return result;
}

const clipTitle = (value: Clip) => value.title || value.source;

function pageText(value: Clip): string {
  if (value.pageText.trim()) return value.pageText.trim();
  return value.selection ? '' : value.text.trim();
}

/** The page as the snapshot shows it: title, credit line, paragraphs with their heading levels. */
export function snapshotOf(value: Clip): Snapshot {
  const page = pageText(value);
  if (!page || new TextEncoder().encode(page).length > MAX_CLIP) throw new Error('The browser did not provide a readable page for the PDF snapshot.');
  const headings = [...value.headings];
  const paragraphs = page.split('\n').map(line => line.trim()).filter(Boolean).map(text => {
    const heading = headings[0]?.text.trim() === text ? headings.shift()!.level : 0;
    return { text, heading };
  });
  return {
    title: clipTitle(value), url: value.source,
    credit: [value.author, value.site, value.published].filter(Boolean).join(' · '), paragraphs,
  };
}

/** The Typst job for a snapshot; `layout` is web-snapshot.typ. */
export function snapshotJob(snapshot: Snapshot, layout: string): TypstJob {
  return { files: { 'main.typ': layout, 'snapshot.json': JSON.stringify(snapshot) }, binary: {}, gray: false };
}

/** Every byte but ASCII letters and digits percent-encoded (Rust's NON_ALPHANUMERIC). */
const encodeAll = (text: string) => [...new TextEncoder().encode(text)]
  .map(byte => (/[A-Za-z0-9]/.test(String.fromCharCode(byte)) ? String.fromCharCode(byte) : `%${byte.toString(16).toUpperCase().padStart(2, '0')}`)).join('');

export async function storeWebSource(fs: FileSystem, input: Clip) {
  const clip = validateClip(input);
  const source = snapshotOf(clip);
  const data = new TextEncoder().encode(JSON.stringify({ ...source, author: clip.author, published: clip.published, site: clip.site }, null, 2));
  return storeSnapshot(fs, cleanTitle(source.title) || 'Web page', data, 'webclip');
}

async function storeSnapshot(fs: FileSystem, stem: string, data: Uint8Array, suffix = 'pdf'): Promise<string> {
  for (const folder of ['Attachments', 'Attachments/Web Clips']) {
    const info = await fs.stat(folder);
    if (!info) await fs.mkdir(folder);
    else if (info.kind !== 'directory') throw new Error('Web Clips must be a folder inside the vault.');
  }
  for (let number = 1; ; number++) {
    const path = `Attachments/Web Clips/${number === 1 ? stem : `${stem} ${number}`}.${suffix}`;
    try {
      await fs.writeBytes(path, data, { createOnly: true });
      return path;
    } catch (error) {
      if (!(error instanceof ExistsError)) throw error;
    }
  }
}

/** Saves the snapshot and a Research card linking to it, and cites the snapshot in the Reader.
 * Anything already written is removed again when a later step fails. */
export async function createSnapshotCard(drafts: Drafts, value: Clip, text: string, pdf: Uint8Array): Promise<{ card: Card; text: string }> {
  const fs = drafts.vault.fs;
  const stem = cleanTitle(clipTitle(value)) || 'Web page';
  const path = await storeSnapshot(fs, stem, pdf);
  const filename = path.split('/').pop()!;
  const body = `${text.trimEnd()} [Read web snapshot](/Attachments/Web%20Clips/${encodeAll(filename)})\n`;
  const removeSnapshot = async (error: unknown) => {
    try { await fs.remove(path); } catch (cleanup) {
      throw new Error(`${error instanceof Error ? error.message : error} Could not remove the snapshot at ${path}: ${cleanup instanceof Error ? cleanup.message : cleanup}`);
    }
  };
  let created;
  try {
    created = await drafts.createCard('research', body);
  } catch (error) {
    await removeSnapshot(error);
    throw error;
  }
  try {
    const year = /^\d{4}/.exec(value.published)?.[0] ?? '';
    await updateReader(fs, path, { action: 'citation', citation: { author: value.author, title: clipTitle(value), year, url: value.source } });
  } catch (error) {
    let preserved = false;
    try {
      if ((await fs.readText(created.card.id)) === created.text) await fs.remove(created.card.id);
      else preserved = true;
    } catch { /* already gone */ }
    if (preserved) throw new Error(`${error instanceof Error ? error.message : error} The card at ${created.card.id} changed during save and was preserved.`);
    await removeSnapshot(error);
    throw error;
  }
  return created;
}
