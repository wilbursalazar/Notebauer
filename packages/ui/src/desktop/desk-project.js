// Research Desk's project: the open manuscript, or the book it belongs to. Chapters are the book's manuscripts, or else
// the manuscript's top-level sections; each chapter's research is its stacks' cards. Shared by the Mac and mobile.
import { manuscriptSections, pileCardsById } from './exposition-stacks.js';

// Lines of a leading frontmatter block (none: 0).
export function frontmatterLines(lines) {
  if (!/^---\s*$/.test(lines[0] ?? '')) return 0;
  const close = lines.findIndex((line, index) => index > 0 && /^---\s*$/.test(line));
  return close < 0 ? 0 : close + 1;
}

/** `members`: the chapters' files in order; `sources`: source cards' ids; `texts(ids)`: { id: raw }; `live(id)`: the text
 *  being written, or null. Returns { project (for the workshop's deskOverview), notes: [{ id, raw }] }. */
export async function researchProject({ title: projectTitle, members, inBook, sources, cards, boards: allBoards, texts: read, live = () => null, titleOf }) {
  const texts = await read([...members, ...sources]);
  const liveText = id => live(id) ?? texts[id] ?? '';
  const noteIds = new Set();
  const chapters = [];
  for (const id of members) {
    const text = liveText(id);
    const board = allBoards.find(item => item.manuscript === id);
    const piles = board ? pileCardsById(board, cards) : new Map();
    const pileFor = key => board?.piles?.find(pile => pile.title === key)?.id;
    const notesOf = keys => [...new Set(keys.flatMap(key => (piles.get(pileFor(key)) ?? []).map(item => item.id)))];
    const title = titleOf(id);
    if (inBook) {
      const ids = notesOf((board?.piles ?? []).map(pile => pile.title));
      ids.forEach(note => noteIds.add(note));
      chapters.push({ id, title, text, noteIds: ids });
      continue;
    }
    const sections = manuscriptSections(text);
    // No headings: the whole exposition is one chapter, with all of its research.
    if (!sections.length) {
      const ids = notesOf((board?.piles ?? []).map(pile => pile.title));
      ids.forEach(note => noteIds.add(note));
      chapters.push({ id, title, text: text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, ''), noteIds: ids });
      continue;
    }
    const top = Math.min(...sections.map(section => section.level));
    let level = top;
    if (sections.filter(section => section.level === top).length === 1 && sections.some(section => section.level > top)) {
      level = Math.min(...sections.filter(section => section.level > top).map(section => section.level));
    }
    // Footnotes are defined once, often at the end: each chapter gets the definitions its own text refers to.
    const lines = text.split('\n');
    const definitions = new Map();
    lines.forEach(line => { const found = /^\[\^([^\]\s]+)\]:/.exec(line); if (found) definitions.set(found[1], line); });
    const heads = sections.filter(section => section.level <= level);
    // Text above the first chapter (an abstract, an epigraph, the lines under the title) belongs to the first chapter.
    let carry = frontmatterLines(lines);
    heads.forEach((head, index) => {
      const end = heads[index + 1]?.line ?? lines.length + 1;
      const within = sections.filter(section => section.line >= head.line && section.line < end);
      const ids = notesOf(within.map(section => section.key));
      const start = carry ?? head.line - 1;
      const own = lines.slice(start, end - 1).filter(line => !/^\[\^[^\]\s]+\]:/.test(line)).join('\n');
      // The manuscript's own title above its chapters is a chapter only when research sits under it.
      if (level > head.level && !ids.length && heads.length > 1) return;
      carry = null;
      const used = [...new Set([...own.matchAll(/\[\^([^\]\s]+)\](?!:)/g)].map(match => match[1]))];
      const notes = used.map(label => definitions.get(label)).filter(Boolean);
      ids.forEach(note => noteIds.add(note));
      chapters.push({ id: `${id}#${head.key}`, title: head.title, text: notes.length ? `${own}\n\n${notes.join('\n')}` : own, noteIds: ids });
    });
  }
  const noteTexts = noteIds.size ? await read([...noteIds]) : {};
  const note = id => ({ id, raw: noteTexts[id] ?? '' });
  return {
    project: { title: projectTitle, chapters: chapters.map(({ noteIds: ids, ...chapter }) => ({ ...chapter, notes: ids.map(note) })),
      sources: sources.map(id => ({ id, raw: texts[id] ?? '' })) },
    notes: [...noteIds].map(note),
  };
}
