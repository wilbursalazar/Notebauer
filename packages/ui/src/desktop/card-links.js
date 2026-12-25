import { locateAsset } from '@notebauer/core/assets.ts';

const stem = path => path.replace(/\.md$/i, '');
const key = value => value.normalize('NFC').toLowerCase();

export function cardLink(id, cards) {
  const path = stem(id);
  const name = path.split('/').at(-1);
  if (/[#|\[\]]/.test(path) || /\.(pdf|epub|md)$/i.test(path) || path.trim() !== path) {
    const label = name.replace(/[\\\[\]]/g, '\\$&');
    const url = id.split('/').map(part => encodeURIComponent(part).replace(/[()]/g, char =>
      '%' + char.charCodeAt(0).toString(16))).join('/');
    return `[${label}](/${url})`;
  }
  const matches = cards.filter(card => key(stem(card.id).split('/').at(-1)) === key(name));
  return `[[${matches.length === 1 && matches[0].id === id ? name : path.includes('/') ? path : '/' + path}]]`;
}

export function pdfLink(value, wiki, source) {
  const hash = value.indexOf('#');
  const raw = (hash < 0 ? value : value.slice(0, hash)).trim();
  if (/^[a-z][a-z\d+.-]*:/i.test(raw)) return null;
  const anchored = raw.startsWith('/');
  let path;
  try { path = wiki && !anchored ? raw : decodeURIComponent(raw); }
  catch { return null; }
  if (!/\.(pdf|epub|webclip)$/i.test(path)) return null;

  const parts = (anchored ? path.slice(1) : path).split('/');
  if (/[\\:\p{Cc}]/u.test(path) || parts.includes('') || ((wiki || anchored) && parts.includes('..'))) {
    throw new Error('This PDF path is not supported.');
  }
  const resolved = wiki || anchored ? [] : source?.split('/').slice(0, -1) ?? [];
  for (const part of parts) {
    if (part === '..') {
      if (!resolved.length) throw new Error('This PDF link leaves the selected vault.');
      resolved.pop();
    } else if (part !== '.') resolved.push(part);
  }
  const params = new URLSearchParams(hash < 0 ? '' : value.slice(hash + 1));
  // Swift's ReaderLinks: PDFs link by page, books by chapter (both 1-based).
  const page = Number(params.get('page') ?? params.get('chapter'));
  return { id: resolved.join('/'), page: Number.isSafeInteger(page) && page > 0 ? page : undefined, highlight: params.get('highlight') };
}

/** The vault path of any other file a card links to (a picture, a recording…), or null for a note, a heading or the web. */
export function fileLink(value, wiki, source) {
  const raw = value.split('#')[0].trim().replace(/^<|>$/g, '');
  if (wiki || /^[a-z][a-z\d+.-]*:/i.test(raw) || !/\.[a-z\d]{1,8}$/i.test(raw) || /\.md$/i.test(raw)) return null;
  const anchored = raw.startsWith('/');
  const path = locateAsset(anchored ? '' : source ?? '', anchored ? raw.slice(1) : raw, '');
  if (!path) throw new Error('This link leaves the selected vault.');
  return path;
}

export function matchWikiPdf(path, files) {
  const direct = files.find(file => file.path === path);
  if (direct) return direct.path;
  const target = key(path);
  const exact = files.filter(file => key(file.path) === target);
  if (exact.length === 1) return exact[0].path;
  const name = key(path.split('/').at(-1));
  const matches = files.filter(file => key(file.path.split('/').at(-1)) === name);
  if (!matches.length) throw new Error('The linked PDF was not found in the vault.');
  if (matches.length !== 1) throw new Error('More than one PDF matches this link. Use a folder path.');
  return matches[0].path;
}

export function resolveCardLink(value, wiki, source, cards) {
  const hash = value.indexOf('#');
  let path = (hash < 0 ? value : value.slice(0, hash)).trim();
  let heading = hash < 0 ? null : value.slice(hash + 1).trim();
  if (!wiki) {
    try {
      path = decodeURIComponent(path).trim();
      if (heading !== null) heading = decodeURIComponent(heading).trim();
    } catch {
      throw new Error('The note link is invalid.');
    }
  }
  if (heading === '') throw new Error('The linked heading is empty.');
  if (heading?.startsWith('^') && !/^\^[\w-]+$/.test(heading)) throw new Error('Invalid passage identifier.');
  if (!path && heading) return { heading };
  if (!path || /[\\:\p{Cc}]/u.test(path) || (!wiki && !/\.md$/i.test(path))) {
    throw new Error('This note path is not supported.');
  }

  const anchored = path.startsWith('/');
  path = stem(anchored ? path.slice(1) : path);
  const components = path.split('/');
  const explicit = components[0] === '.';
  const parent = components.includes('..');
  if (components.includes('') || (parent && (wiki || anchored || !source))) {
    throw new Error('This note path is not supported.');
  }

  const byPath = target => {
    const exact = cards.find(card => stem(card.id) === target);
    if (exact) return [exact];
    const pathKey = key(target);
    return cards.filter(card => key(stem(card.id)) === pathKey);
  };
  let matches = [];
  if (!anchored && (!wiki || explicit)) {
    const relative = source?.split('/').slice(0, -1) ?? [];
    for (const part of components) {
      if (part === '..') {
        if (!relative.length) throw new Error('This link leaves the selected vault.');
        relative.pop();
      } else if (part !== '.') relative.push(part);
    }
    matches = byPath(relative.join('/'));
  }
  if (!matches.length && !explicit && !parent) {
    matches = anchored || components.length > 1 ? byPath(path)
      : cards.filter(card => key(stem(card.id).split('/').at(-1)) === key(path));
  }
  if (!matches.length) {
    const title = components.at(-1).trim();
    if (!heading?.startsWith('^') && wiki && title && title !== '.' && !/\.(pdf|epub)$/i.test(title)) return { newTitle: title };
    throw new Error('The linked note was not found.');
  }
  if (matches.length > 1) throw new Error('More than one note matches this link. Use a folder path.');
  return { entry: matches[0], heading };
}

const passageId = /(?:^|[ \t])\^([\w-]+)[ \t]*$/;

export function passageLink(id, cards, line, token) {
  const existing = passageId.exec(line)?.[1];
  const anchor = '^' + (existing || token);
  const base = cardLink(id, cards);
  const link = base.startsWith('[[') ? base.slice(0, -2) + '#' + anchor + ']]' : base.slice(0, -1) + '#' + anchor + ')';
  return { link, anchor, insert: existing ? '' : ' ' + anchor };
}

export function headingLine(text, heading) {
  if (!heading) return null;
  const target = key(heading);
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  let first = 0;
  if (/^---[ \t]*$/.test(lines[0])) {
    const end = lines.findIndex((line, index) => index > 0 && /^(?:---|\.\.\.)[ \t]*$/.test(line));
    if (end > 0 && lines.slice(1, end).some(line => /^[A-Za-z_][A-Za-z0-9_. -]*:/.test(line))) first = end + 1;
  }
  let passage = null;
  let fence;
  for (let index = first; index < lines.length; index++) {
    const line = lines[index];
    const marker = /^\s*(```|~~~)/.exec(line)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker === fence) fence = null;
    } else if (!fence) {
      if (target.startsWith('^')) {
        if (!/^(?: {4}|\t)/.test(line) && passageId.exec(line)?.[1]?.toLowerCase() === target.slice(1)) {
          if (passage) throw new Error('More than one passage has this identifier.');
          passage = index + 1;
        }
        continue;
      }
      const title = /^ {0,3}#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$/.exec(line)?.[1];
      if (title && key(title.trim()) === target) return index + 1;
    }
  }
  if (passage) return passage;
  if (target.startsWith('^')) throw new Error('The linked passage was not found.');
  throw new Error('The linked heading was not found.');
}

/** A Zotero page link (`zotero://open-pdf/library/items/KEY?page=42&annotation=ID`, Swift's ReaderLinks):
 * the attachment, its library, the printed page and the annotation. Null for any other link. */
export function zoteroReaderLink(value) {
  const match = /^zotero:\/\/open-pdf\/(library|groups\/(\d+))\/items\/([A-Za-z0-9]{1,32})(?:\?([^#\s]*))?$/i.exec(value.trim());
  if (!match) return null;
  const params = new URLSearchParams(match[4] ?? '');
  const page = Number(params.get('page'));
  const annotation = params.get('annotation');
  return { library: match[2] ?? 'personal', attachment: match[3], page: Number.isSafeInteger(page) && page > 0 ? page : null,
    highlight: annotation && /^[A-Za-z0-9]{1,32}$/.test(annotation) ? annotation : null };
}

/** The [[ link picker's rows: the card's title, its folder beside it, and the shortest link that finds it
 * ([[Name]], or the folder only when two cards share a name; a Markdown link for names [[ ]] can't hold). */
export function linkPickerItems(cards) {
  return cards.filter(entry => !entry.flashcard).map(entry => {
    const path = entry.id.replace(/\.md$/i, '');
    const link = cardLink(entry.id, cards);
    const wiki = /^\[\[(.*)\]\]$/.exec(link);
    const name = path.split('/').at(-1);
    const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
    const label = entry.title?.trim() || name;
    return { id: entry.id, label, detail: folder, search: `${label} ${path}`.normalize('NFC').toLowerCase(),
      destination: wiki ? wiki[1] : path, insert: wiki ? null : link };
  });
}

/** A lookup from a [[link]] target to its card's title: by name, or by folder path when one is given.
 * null when no single card matches. Rebuilt only when the card list changes. */
export function linkTitleLookup() {
  let index = { cards: null };
  return (cards, target) => {
    if (index.cards !== cards) {
      const byName = new Map(), byPath = new Map();
      for (const entry of cards ?? []) {
        const path = entry.id.replace(/\.md$/i, '').normalize('NFC').toLowerCase();
        const title = entry.title?.trim();
        byPath.set(path, title);
        const name = path.split('/').at(-1);
        byName.set(name, byName.has(name) ? null : title);
      }
      index = { cards, byName, byPath };
    }
    const key = target.trim().replace(/^\//, '').replace(/\.md$/i, '').normalize('NFC').toLowerCase();
    return (key.includes('/') ? index.byPath.get(key) : index.byName.get(key)) || null;
  };
}
