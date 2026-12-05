import { manuscriptOutline, plainTitle, sectionAtLine } from './app-layout.js';
import { cardMarkdown, researchCitations } from './zotero-citations.js';

// Swift shows the passage in Research without its headings, footnotes, or Markdown marks.
export function researchCardText(raw) {
  const { lines, definitionLines } = cardMarkdown(raw.replace(/^\uFEFF/, ''));
  return lines.filter((line, index) => !definitionLines.has(index) && !/^#{1,6}[ \t]/.test(line.trimStart()))
    .map(line => line.replace(/^> ?|\[\^[^\]]+\]|[*_=~`]|\[\[|\]\]/g, '').trim())
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function insertCitation(text, at, citation) {
  return manuscriptInsertion('', text, at, citation);
}

export function manuscriptInsertion(card, text, at, citationLink) {
  const { lines, definitions, definitionLines } = cardMarkdown(card);
  let next = 1;
  for (const [, label] of text.matchAll(/\[\^(\d+)\]/g)) next = Math.max(next, Number(label) + 1);
  const notes = [];
  let inserted;
  let caret;
  if (citationLink !== undefined) {
    inserted = `[^${next}]`;
    caret = at + inserted.length;
    notes.push([next, researchCitations(card)[0]?.text ?? citationLink]);
  } else {
    const passage = lines.filter((line, index) => {
      const trimmed = line.trimStart();
      return !/^#{1,6}[ \t]/.test(trimmed) && !definitionLines.has(index);
    }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
    if (!passage) return null;
    const renamed = new Map();
    let piece = passage.replace(/\[\^([^\]\s]+)\](?!:)/g, (marker, label) => {
      if (!definitions.has(label)) return marker;
      if (!renamed.has(label)) {
        renamed.set(label, next);
        notes.push([next++, definitions.get(label)]);
      }
      return `[^${renamed.get(label)}]`;
    });
    for (const source of researchCitations(card)) {
      if (!source.key || source.label !== null || piece.includes(source.text)) continue;
      piece += `[^${next}]`;
      notes.push([next++, source.text]);
    }
    const before = at > 0 && text[at - 1] !== '\n' ? '\n\n' : at > 1 && text[at - 2] !== '\n' ? '\n' : '';
    const after = at < text.length && text[at] !== '\n' ? '\n\n' : '';
    inserted = before + piece + after;
    caret = at + before.length + piece.length;
  }
  let result = text.slice(0, at) + inserted + text.slice(at);
  let appendix = '';
  for (const [label, note] of notes) {
    const trailing = /\n*$/.exec(result)[0].length;
    const lastNote = /(?:^|\n)\[\^[^\]\s]+\]:[^\n]*(?:\n(?: {4}|\t)[^\n]*)*\s*$/.test(result);
    const wanted = lastNote ? 1 : 2;
    const addition = '\n'.repeat(Math.max(0, wanted - trailing)) + `[^${label}]: ${note}\n`;
    appendix += addition;
    result += addition;
  }
  const changes = [{ from: at, insert: at === text.length ? inserted + appendix : inserted }];
  if (appendix && at !== text.length) changes.push({ from: text.length, insert: appendix });
  return { changes, caret };
}

export function researchSectionInsertion({ card = '', text, at, title, level, source }) {
  const sections = manuscriptOutline(text);
  const line = text.slice(0, at).split('\n').length;
  const containing = sections.findLast(section => section.line <= line && section.level <= level);
  const next = sections.find(section => section.line > (containing?.line ?? line) && section.level <= level);
  const trailingNotes = /(?:^|\n)((?:\[\^[^\]\s]+\]:[^\n]*(?:\n|$))+[ \t\n]*)$/.exec(text);
  let from = trailingNotes ? text.length - trailingNotes[1].length : text.length;
  if (next) {
    const before = text.split('\n', next.line - 1).join('\n').length + 1;
    from = Math.min(from, before);
  }
  const prefix = text.slice(0, from);
  const gap = prefix.trim() ? '\n'.repeat(Math.max(0, 2 - (/\n*$/.exec(prefix)[0].length))) : '';
  const heading = `${'#'.repeat(level)} ${plainTitle(title) || 'Untitled'}`;
  const start = from + gap.length;
  let updated = prefix + gap + heading + '\n\n' + (source ? `From ${source}\n\n` : '') + text.slice(from);
  const passage = manuscriptInsertion(card, updated, start + heading.length);
  if (passage) {
    for (const change of [...passage.changes].reverse()) {
      updated = updated.slice(0, change.from) + change.insert + updated.slice(change.from);
    }
  }
  const section = sectionAtLine(manuscriptOutline(updated), updated.slice(0, start).split('\n').length);
  return { changes: [{ from, to: text.length, insert: updated.slice(from) }], caret: start + heading.length, section };
}
