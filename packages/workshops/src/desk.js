// Research Desk: a manuscript (or a book of manuscripts) seen as a research project. Pure functions over
// Markdown text; the app gathers the chapters, their research cards and the source cards, the workshop
// answers what the writer needs to know: how far each chapter is, which research it hasn't used yet,
// which citations lack a page, what the sources say on each theme, and how each source is used.

import { citations, citationPage, citesSource, normalize, readSource } from '../../ui/src/shared/source-identity.mjs';

const FRONTMATTER = /^\uFEFF?---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
const fileName = id => String(id ?? '').split('/').at(-1).replace(/\.md$/i, '');
const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Words in prose: not frontmatter, comments, footnote definitions, Source lines or Markdown marks. */
export function proseWords(text) {
  const body = String(text ?? '').replace(FRONTMATTER, '').replace(/<!--[\s\S]*?-->/g, '')
    .split(/\r?\n/).filter(line => !/^\s*(?:\[\^[^\]]+\]:|(?:\[\d+\][ \t]*)?Source(?: card)?:)/i.test(line)).join('\n')
    .replace(/\[\^[^\]]+\]/g, '').replace(/!?\[\[([^\]|]*\|)?([^\]]*)\]\]/g, '$2').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
  return body.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
}

/** A research card read for the desk: { id, title, quote, source (citation without page), page, tags }. */
export function readNote(raw, id) {
  const text = String(raw ?? '').replace(FRONTMATTER, '');
  const title = /^#\s+(.+)$/m.exec(text)?.[1]?.trim() ?? fileName(id);
  const cited = citations(text);
  const tags = new Set([...text.matchAll(/(?:^|\s)#([\p{L}\p{N}_/-]*\p{L}[\p{L}\p{N}_/-]*)/gu)].map(match => match[1].toLowerCase()));
  const body = text.split(/\r?\n/).filter(line => line.trim() && !/^#{1,6}\s/.test(line) && !/^\s*(?:\[\^[^\]]+\]:|(?:\[\d+\][ \t]*)?Source(?: card)?:)/i.test(line))
    .join(' ').replace(/^\s*>\s?/gm, '').replace(/(?:^|\s)#[\p{L}\p{N}_/-]+/gu, ' ').replace(/\s+/g, ' ').trim();
  const first = cited[0] ?? '';
  const page = first ? citationPage(first) : '';
  const source = first.replace(/,\s*(?:pp?\.\s*)?[0-9ivxlcdm]+(?:\s*[–—-]\s*[0-9ivxlcdm]+)?\s*\.?\s*$/i, '').replace(/\.$/, '').trim();
  return { id, title, quote: body, source, page, tags: [...tags] };
}

// The plain words of a citation, for grouping notes by source ("Augustine, *Confessions*" → "Augustine, Confessions").
const sourceLabel = citation => citation.replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, '$2').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_]/g, '').trim();

/** Whether the chapter's text already uses this note: links to it, quotes it, or cites its source at its page. */
export function noteUsed(note, chapterText, chapterCitations = citations(chapterText)) {
  const said = ` ${normalize(chapterText)} `;
  const links = [...String(chapterText).matchAll(/\[\[([^\]|#]+)/g)].map(match => normalize(fileName(match[1])));
  if (links.includes(normalize(fileName(note.id))) || links.includes(normalize(note.title))) return true;
  // Eight words of the passage in a row is a quotation of it.
  const words = normalize(note.quote).split(' ').filter(Boolean);
  for (let start = 0; start + 8 <= Math.min(words.length, 60); start += 4) {
    if (said.includes(` ${words.slice(start, start + 8).join(' ')} `)) return true;
  }
  if (!note.source) return false;
  const work = { id: '', title: titleOf(note.source), author: authorOf(note.source), ids: {} };
  if (!work.title) return false;
  return chapterCitations.some(line => citesSource(line, work) && (!note.page || citationPage(line) === note.page));
}

const titleOf = citation => /[*_]([^*_]+)[*_]|“([^”]+)”|"([^"]+)"/.exec(citation)?.slice(1).find(Boolean)?.trim() ?? '';
const authorOf = citation => {
  const at = citation.search(/[*_“"]/);
  return at > 0 ? citation.slice(0, at).replace(/[,\s]+$/, '') : '';
};

/**
 * The desk's overview. project: { title, chapters: [{ id, title, text, notes: [{ id, raw }] }], sources: [{ id, raw }] }.
 * Returns { title, words, chapters: [{ id, title, words, notes, used, unused: [{ id, title }], cited, sources,
 * pagesMissing }], sources: [{ id, title, author, cites, chapters, pages, notes }], uncited: [{ label, cites }] }.
 */
export function deskOverview(project) {
  const library = (project.sources ?? []).map(({ id, raw }) => readSource(raw, id));
  const usage = new Map(library.map(source => [source.id, { cites: 0, chapters: new Set(), pages: new Set(), notes: 0 }]));
  const unknown = new Map();
  const chapters = [];
  for (const chapter of project.chapters ?? []) {
    const cited = citations(chapter.text);
    const notes = (chapter.notes ?? []).map(({ id, raw }) => readNote(raw, id));
    const unused = notes.filter(note => !noteUsed(note, chapter.text, cited));
    const named = new Set();
    let pagesMissing = 0;
    for (const line of cited) {
      const match = library.find(source => citesSource(line, source));
      if (!citationPage(line) && !/https?:\/\//.test(line)) pagesMissing++;
      if (match) {
        const use = usage.get(match.id);
        use.cites++;
        use.chapters.add(chapter.title);
        if (citationPage(line)) use.pages.add(citationPage(line));
        named.add(match.id);
      } else {
        const label = sourceLabel(line.replace(/,\s*(?:pp?\.\s*)?[0-9ivxlcdm]+(?:\s*[–—-]\s*[0-9ivxlcdm]+)?\s*\.?\s*$/i, '').replace(/\.$/, ''));
        if (label) { unknown.set(label, (unknown.get(label) ?? 0) + 1); named.add(label); }
      }
    }
    for (const note of notes) {
      const match = note.source && library.find(source => citesSource(note.source, source));
      if (match) usage.get(match.id).notes++;
    }
    chapters.push({
      id: chapter.id, title: chapter.title, words: proseWords(chapter.text), target: chapter.target ?? null,
      notes: notes.length, used: notes.length - unused.length, unused: unused.map(({ id, title }) => ({ id, title })),
      cited: cited.length, sources: named.size, pagesMissing,
    });
  }
  const sources = library.map(source => {
    const use = usage.get(source.id);
    return { id: source.id, title: source.title, author: source.author, cites: use.cites, chapters: [...use.chapters], pages: [...use.pages].sort(pageOrder), notes: use.notes };
  }).filter(source => source.cites || source.notes)
    .sort((a, b) => b.cites - a.cites || order.compare(a.title, b.title));
  return {
    title: project.title, words: chapters.reduce((sum, chapter) => sum + chapter.words, 0), chapters, sources,
    uncited: [...unknown].map(([label, cites]) => ({ label, cites })).sort((a, b) => b.cites - a.cites || order.compare(a.label, b.label)),
  };
}

const pageOrder = (a, b) => (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0) || a.localeCompare(b);

/**
 * Themes across the project's research: every tag, and for a chosen tag its notes grouped by source, so
 * what each work says on the theme sits side by side. notes: [{ id, raw }] (each research card once).
 * Returns { tags: [{ tag, notes, sources }], groups: [{ source, notes: [{ id, title, quote, page }] }] }.
 */
export function deskThemes(notes, chosen = null) {
  const read = notes.map(({ id, raw }) => readNote(raw, id));
  const counts = new Map();
  for (const note of read) for (const tag of note.tags) {
    if (!counts.has(tag)) counts.set(tag, { notes: 0, sources: new Set() });
    counts.get(tag).notes++;
    counts.get(tag).sources.add(sourceLabel(note.source) || '—');
  }
  const tags = [...counts].map(([tag, { notes: count, sources }]) => ({ tag, notes: count, sources: sources.size }))
    .sort((a, b) => b.sources - a.sources || b.notes - a.notes || order.compare(a.tag, b.tag));
  const wanted = chosen?.toLowerCase().replace(/^#/, '');
  const groups = new Map();
  for (const note of wanted ? read.filter(item => item.tags.includes(wanted)) : []) {
    const label = sourceLabel(note.source) || 'Your own notes';
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push({ id: note.id, title: note.title, quote: note.quote.length > 320 ? note.quote.slice(0, 317).trimEnd() + '…' : note.quote, page: note.page });
  }
  return {
    tags,
    groups: [...groups].map(([source, list]) => ({ source, notes: list.sort((a, b) => pageOrder(a.page, b.page)) }))
      .sort((a, b) => (a.source === 'Your own notes') - (b.source === 'Your own notes') || order.compare(a.source, b.source)),
  };
}
