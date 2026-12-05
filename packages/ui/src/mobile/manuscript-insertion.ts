import { cardBody, cardPath, manuscriptSections } from './exposition.ts';
import type { Note } from './vault';

export type ResearchInsertion = 'passage' | 'link' | { citation: string };
export type ResearchSectionLevel = 1 | 2 | 3;

export interface ManuscriptEdit {
  changes: { from: number; insert: string }[];
  caret: number;
}

const heading = /^ {0,3}#{1,6}[ \t]+/;
const definition = /^ {0,3}\[\^([^\]\s]+)\]:[ \t]*(.*)$/;
const sourceLine = /^ {0,3}(?:\[\d+\][ \t]*)?Source:[ \t]*(.+)$/i;
const continuation = /^(?: {4}|\t)\s*\S/;

function markdownLines(text: string) {
  let fence = '';
  return text.split('\n').map(line => {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    const code = Boolean(fence || marker || /^(?: {4}|\t)/.test(line));
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1].startsWith(fence) && !marker[2].trim()) fence = '';
    }
    return { line, code };
  });
}

interface SavedSource {
  text: string;
  note?: string;
}

function readResearch(raw: string) {
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const body = cardBody(text);
  const metadata = text.slice(0, text.length - body.length);
  const lines = markdownLines(body);
  const definitions = new Map<string, string>();
  const sources: SavedSource[] = [];
  const passage: typeof lines = [];
  for (let index = 0; index < lines.length; index++) {
    const item = lines[index];
    const footnote = !item.code && definition.exec(item.line);
    if (footnote) {
      const [, note, firstLine] = footnote;
      const parts = [firstLine.trimEnd()];
      while (index + 1 < lines.length) {
        let following = index + 1;
        while (following < lines.length && !lines[following].line.trim()) following++;
        if (!continuation.test(lines[following]?.line ?? '')) break;
        do { parts.push(lines[++index].line); } while (index < following);
      }
      if (!definitions.has(note)) {
        const text = parts.join('\n');
        definitions.set(note, text);
        sources.push({ text, note });
      }
      continue;
    }
    if (!item.code) {
      const source = sourceLine.exec(item.line)?.[1];
      if (source) sources.push({ text: source.trimEnd() });
      if (heading.test(item.line)) continue;
      if (!item.line.trim() && !passage.at(-1)?.line.trim() && !passage.at(-1)?.code) continue;
    }
    passage.push(item);
  }
  while (passage.length && !passage.at(-1)!.line.trim()) passage.pop();
  return { definitions, sources, passage, metadata };
}

const codeSpan = /(`+)(?!`)[^\n]*?(?<!`)\1(?!`)/g;
const zoteroLink = /(?<!!)\[((?:\\.|[^\]\\\n])*)\]\((zotero:\/\/[^)\s]+)\)/gi;

function zoteroItem(raw: string) {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'zotero:' || !['select', 'open-pdf', 'open'].includes(url.hostname) ||
      url.username || url.password || url.port) return null;
    const location = /^\/(library|groups\/\d+)\/items\/([a-z0-9]+)$/i.exec(url.pathname);
    return location && { action: url.hostname, location: location[1], key: location[2] };
  } catch { return null; }
}

function linkedSources(text: string) {
  const visible = text.replace(codeSpan, value => ' '.repeat(value.length));
  const links = [...visible.matchAll(zoteroLink)].map(match => ({ match, item: zoteroItem(match[2]) }))
    .filter(link => link.item);
  const items = links.filter(link => link.item?.action === 'select');
  if (!items.length) return links.map(({ match }) => links.length === 1 ? text : match[0]);
  if (items.length === 1) return [text];
  return items.map(({ match }, index) => text.slice(match.index, items[index + 1]?.match.index ?? text.length)
    .trim().replace(/\s*(?:[;,]|and)\s*$/i, ''));
}

function legacyZoteroSource(metadata: string, sources: SavedSource[]) {
  const values = new Map<string, string>();
  for (const [, field, saved] of metadata.matchAll(/^(zotero(?:-library|-pdf|-cite)?):[ \t]*(.+)$/gm)) {
    const value = saved.trim();
    if (value.startsWith('"')) {
      try { const parsed = JSON.parse(value); if (typeof parsed === 'string') values.set(field, parsed); } catch { continue; }
    } else values.set(field, value.replace(/^'(.*)'$/, '$1'));
  }
  const key = values.get('zotero');
  const library = values.get('zotero-library') || 'personal';
  if (!key || !/^[a-z0-9]+$/i.test(key) || (library !== 'personal' && !/^\d+$/.test(library))) return '';
  const location = library === 'personal' ? 'library' : `groups/${library}`;
  const title = (values.get('zotero-cite') || `Zotero item ${key}`).replace(/\s+/g, ' ').trim().replace(/\.$/, '');
  const base = title.replace(/[.)]+$/, '');
  const source = sources.filter(item => !item.note).at(-1)?.text;
  const pages = base && source?.startsWith(base) ? source.slice(base.length).replace(/^[,; ]+|[.) ]+$/g, '') : '';
  const page = /^(?:pp?\.\s*)?(\d+)(?:\s*[-–—]\s*\d+)?$/i.exec(pages)?.[1];
  const pdf = values.get('zotero-pdf');
  const escape = (label: string) => label.replace(/[\[\]]/g, '\\$&');
  const item = `[${escape(title)}](zotero://select/${location}/items/${key})`;
  const locator = page && pdf && /^[a-z0-9]+$/i.test(pdf)
    ? `[${escape(pages)}](zotero://open-pdf/${location}/items/${pdf}?page=${page})` : escape(pages);
  return pages ? `${item}, ${locator}.` : `${item}.`;
}

export function savedCitationSources(raw: string) {
  const { sources, metadata } = readResearch(raw);
  const linked = sources.flatMap(source => linkedSources(source.text));
  const legacy = legacyZoteroSource(metadata, sources);
  const legacyURI = legacy.match(/zotero:\/\/select\/[^)\s]+/)?.[0];
  if (legacyURI && !linked.some(text => text.includes(legacyURI))) linked.push(legacy);
  return [...new Set(linked.length ? linked : sources.map(item => item.text).filter(Boolean))];
}

export function researchLink(id: string) {
  const path = cardPath(id);
  if (id.normalize('NFC') === id && !/[|#\[\]]/.test(path) && !/\.(pdf|epub|md)$/i.test(path) && path.trim() === path) return `[[${path}]]`;
  const label = path.split('/').at(-1)!.replace(/[\\\[\]]/g, '\\$&');
  const target = id.split('/').map(part => encodeURIComponent(part).replace(/[()]/g, character => character === '(' ? '%28' : '%29')).join('/');
  return `[${label}](/${target})`;
}

function nextNote(text: string) {
  let next = 1n;
  for (const [, label] of text.matchAll(/\[\^(\d+)\]/g)) {
    const number = BigInt(label);
    if (number >= next) next = number + 1n;
  }
  return next;
}

export function insertResearch(raw: string, id: string, text: string, at: number, action: ResearchInsertion): ManuscriptEdit | null {
  if (action === 'link') {
    const link = researchLink(id);
    const before = at > 0 && !/\s/.test(text[at - 1]) ? ' ' : '';
    const after = at < text.length && !/[\s.,;:!?)]/.test(text[at]) ? ' ' : '';
    return { changes: [{ from: at, insert: before + link + after }], caret: at + before.length + link.length };
  }

  let next = nextNote(text);
  const notes = new Map<string, string>();
  let inserted: string;
  let caret: number;
  if (typeof action === 'object') {
    inserted = `[^${next}]`;
    caret = at + inserted.length;
    notes.set(String(next), action.citation);
  } else {
    const { passage, definitions, sources, metadata } = readResearch(raw);
    if (!passage.length) return null;
    const renamed = new Map<string, string>();
    let piece = passage.map(({ line, code }) => code ? line : line.replace(
      /(`+)(?!`)[^\n]*?(?<!`)\1(?!`)|\\.|\[\^([^\]\s]+)\](?!:)/g, (token, _ticks, label: string | undefined) => {
        if (!label || !definitions.has(label)) return token;
        let number = renamed.get(label);
        if (!number) {
          number = String(next++);
          renamed.set(label, number);
          notes.set(number, definitions.get(label)!);
        }
        return `[^${number}]`;
      })).join('\n');
    const saved = sources.filter(source => !source.note).flatMap(source => linkedSources(source.text));
    const legacy = legacyZoteroSource(metadata, sources);
    const legacyURI = legacy.match(/zotero:\/\/select\/[^)\s]+/)?.[0];
    if (legacyURI && ![...saved, ...notes.values()].some(source => source.includes(legacyURI))) saved.push(legacy);
    for (const source of new Set(saved)) {
      if (piece.includes(source) || [...notes.values()].includes(source)) continue;
      const number = String(next++);
      notes.set(number, source);
      piece += `[^${number}]`;
    }
    const lineStart = at ? text.lastIndexOf('\n', at - 1) + 1 : 0;
    const nextLine = text.indexOf('\n', at);
    const lineEnd = nextLine === -1 ? text.length : nextLine;
    if (heading.test(text.slice(lineStart, lineEnd))) at = lineEnd;
    const prefix = text.slice(0, at);
    const suffix = text.slice(at);
    const before = prefix.trim() ? '\n'.repeat(Math.max(0, 2 - (/\n*$/.exec(prefix)![0].length))) : '';
    const after = suffix.trim() ? '\n'.repeat(Math.max(0, 2 - (/^\n*/.exec(suffix)![0].length))) : '';
    inserted = before + piece + after;
    caret = at + before.length + piece.length;
  }

  const result = text.slice(0, at) + inserted + text.slice(at);
  const trailing = /\n*$/.exec(result)![0].length;
  const existingNote = /(?:^|\n)\[\^[^\]\s]+\]:[^\n]*(?:\n(?: {4}|\t)[^\n]*)*\s*$/.test(result);
  const gap = '\n'.repeat(Math.max(0, (existingNote ? 1 : 2) - trailing));
  const appendix = notes.size ? gap + [...notes].map(([label, body]) => `[^${label}]: ${body}\n`).join('') : '';
  const changes = [{ from: at, insert: at === text.length ? inserted + appendix : inserted }];
  if (appendix && at !== text.length) changes.push({ from: text.length, insert: appendix });
  return { changes, caret };
}

export function planResearchSection(card: Note & { text: string }, text: string, line: number, level: ResearchSectionLevel) {
  const original = manuscriptSections(text);
  const current = [...original].reverse().find(section => section.line <= line && section.level <= level);
  const next = original.find(section => section.line > (current?.line ?? line) && section.level <= level);
  const lines = markdownLines(text);
  let notesStart = lines.length;
  for (let index = lines.length - 1; index >= 0; index--) {
    const { line, code } = lines[index];
    if (!line.trim() || continuation.test(line)) continue;
    if (code || !definition.test(line)) break;
    notesStart = index;
  }
  const before = Math.min(next ? next.line - 1 : lines.length, notesStart);
  const from = before === lines.length ? text.length : lines.slice(0, before).reduce((offset, item) => offset + item.line.length + 1, 0);
  const prefix = text.slice(0, from);
  const gap = prefix.trim() ? '\n'.repeat(Math.max(0, 2 - (/\n*$/.exec(prefix)![0].length))) : '';
  const title = manuscriptSections(`# ${card.title.replace(/\s+/g, ' ').trim()}`)[0]?.title || 'Untitled';
  const header = `${'#'.repeat(level)} ${title}`;
  const headingLine = (prefix + gap).split('\n').length;
  const seed = `${prefix}${gap}${header}\n\nFrom ${researchLink(card.id)}\n\n${text.slice(from)}`;
  let updated = seed;
  const edit = insertResearch(card.text, card.id, seed, from + gap.length + header.length, 'passage');
  for (const change of [...(edit?.changes ?? [])].reverse()) {
    updated = updated.slice(0, change.from) + change.insert + updated.slice(change.from);
  }

  const sections = manuscriptSections(updated);
  const added = sections.find(section => section.line === headingLine);
  const previous = sections.filter(section => section !== added);
  if (!added || previous.length !== original.length ||
      previous.some((section, index) => section.title !== original[index].title || section.level !== original[index].level)) return null;
  const mapped = new Map(original.map((section, index) => [section.key, previous[index]]));
  return { text: updated, from, added, sections, original, mapped };
}
