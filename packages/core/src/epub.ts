// An EPUB opened for reading (port of Swift's EPUBBook): its spine (the reading order), table of
// contents, printed page numbers when the publisher included them, and the metadata used to cite it.
// EPUB 3 (nav document) and EPUB 2 (NCX). Swift unpacks the book to a cache folder; this reads the
// entries straight from the archive (zip.ts), so chapter locations are paths inside the archive.
import { readZip, type ZipArchive } from './zip.ts';
import { XMLTree } from './xml.ts';
import type { Citation } from './reader.ts';

export interface Chapter {
  /** As the package file names it (percent-decoded), relative to the package file. */
  href: string;
  /** The chapter's path inside the archive. */
  path: string;
}
export interface TOCEntry { title: string; chapter: number; fragment: string | null; depth: number }
export interface PageMarker { label: string; chapter: number; fragment: string | null }

export interface EPUBBook {
  title: string;
  author: string;
  year: string;
  chapters: Chapter[];
  toc: TOCEntry[];
  pages: PageMarker[];
}

export class BookError extends Error {}

const trimmed = (text: string) => text.trim().replace(/\s+/g, ' ');

function percentDecoded(text: string): string {
  try { return decodeURIComponent(text); } catch { return text; }
}

/** Resolves `relative` against the folder of archive path `from` (forward slashes, no leading "/"). */
function resolve(from: string, relative: string): string {
  const parts = relative.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const part of relative.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') parts.pop(); else parts.push(part);
  }
  return parts.join('/');
}

export async function openBook(bytes: Uint8Array, fileName: string): Promise<{ book: EPUBBook; archive: ZipArchive }> {
  let archive: ZipArchive;
  try { archive = readZip(bytes); } catch (error) { throw new BookError(`This EPUB couldn't be unpacked: ${(error as Error).message}`); }
  return { book: await readBook(archive, fileName), archive };
}

/** Reads a book from its archive; `fileName` (without folders) is the fallback title. */
export async function readBook(archive: ZipArchive, fileName: string): Promise<EPUBBook> {
  const read = async (path: string) => (archive.has(path) ? XMLTree.parse(await archive.read(path)) : null);
  const container = await read('META-INF/container.xml').catch(() => null);
  const opfPath = container?.first('rootfile')?.attributes['full-path'];
  if (!opfPath) throw new BookError("This doesn't look like an EPUB (no META-INF/container.xml).");
  const opf = await read(opfPath).catch(() => null);
  if (!opf) throw new BookError("This EPUB's package file is missing or damaged.");
  const metadata = opf.first('metadata');
  const titleNode = metadata?.first('title');
  const title = titleNode ? trimmed(titleNode.text) : fileName.replace(/\.[^.]*$/, '');
  const creators = (metadata?.all('creator') ?? []).map(creator => trimmed(creator.text)).filter(Boolean);
  const date = trimmed(metadata?.first('date')?.text ?? '');
  const year = /\d{4}/.exec(date)?.[0] ?? '';

  const manifest = new Map<string, { href: string; type: string; properties: string }>();
  for (const item of opf.first('manifest')?.all('item') ?? []) {
    const { id, href } = item.attributes;
    if (!id || href == null) continue;
    manifest.set(id, { href: percentDecoded(href), type: item.attributes['media-type'] ?? '', properties: item.attributes.properties ?? '' });
  }
  const spine = opf.first('spine');
  const chapters: Chapter[] = [];
  for (const ref of spine?.all('itemref') ?? []) {
    const item = manifest.get(ref.attributes.idref ?? '');
    if (item && item.type.includes('html')) chapters.push({ href: item.href, path: resolve(opfPath, item.href) });
  }
  if (!chapters.length) throw new BookError('This EPUB has no readable chapters.');

  // Links in the table of contents point at chapter files (and an element id within).
  const chapterIndex = new Map<string, number>();
  chapters.forEach((chapter, index) => { if (!chapterIndex.has(chapter.path)) chapterIndex.set(chapter.path, index); });
  const target = (href: string, doc: string): [number, string | null] | null => {
    const hash = href.indexOf('#');
    const path = percentDecoded(hash < 0 ? href : href.slice(0, hash));
    const index = chapterIndex.get(path === '' ? doc : resolve(doc, path));
    return index == null ? null : [index, hash < 0 ? null : href.slice(hash + 1)];
  };

  const toc: TOCEntry[] = [];
  const pages: PageMarker[] = [];
  const nav = [...manifest.values()].find(item => item.properties.split(' ').includes('nav'));
  const navPath = nav ? resolve(opfPath, nav.href) : null;
  const navTree = navPath ? await read(navPath).catch(() => null) : null;
  if (navPath && navTree) {
    // EPUB 3: <nav epub:type="toc"> and <nav epub:type="page-list">, nested <ol><li><a>.
    for (const section of navTree.all('nav', true)) {
      const type = section.attributes['epub:type'] ?? section.attributes.type ?? '';
      const walk = (list: XMLTree | null, depth: number) => {
        for (const li of list?.all('li') ?? []) {
          const a = li.first('a');
          const found = a?.attributes.href != null ? target(a.attributes.href, navPath) : null;
          if (a && found) {
            const label = trimmed(a.text);
            if (type.includes('page-list')) pages.push({ label, chapter: found[0], fragment: found[1] });
            else if (type.includes('toc') && label) toc.push({ title: label, chapter: found[0], fragment: found[1], depth });
          }
          walk(li.first('ol'), depth + 1);
        }
      };
      if (type.includes('toc') || type.includes('page-list')) walk(section.first('ol'), 0);
    }
  }
  if (!toc.length || !pages.length) {
    const ncxId = spine?.attributes.toc ?? [...manifest].find(([, item]) => item.type === 'application/x-dtbncx+xml')?.[0];
    const ncx = ncxId ? manifest.get(ncxId) : undefined;
    const ncxPath = ncx ? resolve(opfPath, ncx.href) : null;
    const tree = ncxPath ? await read(ncxPath).catch(() => null) : null;
    if (ncxPath && tree) {
      // EPUB 2: <navMap><navPoint><navLabel><text/></navLabel><content src=""/> and <pageList>.
      if (!toc.length) {
        const walk = (node: XMLTree | null, depth: number) => {
          for (const point of node?.all('navPoint') ?? []) {
            const src = point.first('content')?.attributes.src;
            const found = src != null ? target(src, ncxPath) : null;
            if (found) {
              const label = trimmed(point.first('navLabel')?.first('text')?.text ?? '');
              if (label) toc.push({ title: label, chapter: found[0], fragment: found[1], depth });
            }
            walk(point, depth + 1);
          }
        };
        walk(tree.first('navMap', true), 0);
      }
      if (!pages.length) {
        for (const page of tree.first('pageList', true)?.all('pageTarget') ?? []) {
          const src = page.first('content')?.attributes.src;
          const found = src != null ? target(src, ncxPath) : null;
          if (found) pages.push({ label: trimmed(page.first('navLabel')?.first('text')?.text ?? ''), chapter: found[0], fragment: found[1] });
        }
      }
    }
  }
  return { title, author: creators.join('; '), year, chapters, toc, pages: pages.filter(page => page.label) };
}

/** The chapter an archive path belongs to (for links followed inside the book). */
export function chapterFor(book: EPUBBook, path: string): number | null {
  const index = book.chapters.findIndex(chapter => chapter.path === path);
  return index < 0 ? null : index;
}

/** The citation the first time a vault EPUB is opened: the book's own author, title and year
 * ("Hahn, Scott; Mitch, Curtis" becomes "Hahn and Mitch"). */
export function suggestedCitation(book: EPUBBook): Citation {
  const surnames = book.author.split(';').map(name => {
    const trimmedName = name.trim();
    const comma = trimmedName.indexOf(',');
    if (comma >= 0) return trimmedName.slice(0, comma);
    return trimmedName.split(' ').filter(Boolean).pop() ?? trimmedName;
  }).filter(Boolean);
  const names = surnames.length === 0 ? '' : surnames.length === 1 ? surnames[0]
    : surnames.length === 2 ? `${surnames[0]} and ${surnames[1]}` : `${surnames[0]} et al.`;
  return { author: names, title: book.title, year: book.year };
}

/** How a highlight is cited: the printed page when the book has page numbers, else the nearest
 * heading of the table of contents before it, in quotes; `page` and `toc` are the indexes the reader
 * found (the last marker before the passage). */
export function locationLabel(book: EPUBBook, page: number | null, entry: number | null, chapter: number): string {
  if (page != null && book.pages[page]) return book.pages[page].label;
  if (entry != null && book.toc[entry]) return `“${book.toc[entry].title}”`;
  // No marker inside the chapter: the last heading in an earlier chapter, else the chapter number.
  const earlier = [...book.toc].reverse().find(item => item.chapter < chapter);
  return earlier ? `“${earlier.title}”` : `ch. ${chapter + 1}`;
}
