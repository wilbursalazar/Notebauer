// What a capture says on its card: the words, and where they came from.
import { formatZoteroCitation } from './zotero-citations.js';
import { typedCitation } from '../shared/same-source.mjs';

export const heading = text => text.trim().replace(/\s+/g, ' ');
const linkLabel = text => heading(text).replace(/[\[\]\\]/g, '\\$&');
const literalWebText = text => text.replace(/[\\`*_\[\]<>~]/g, '\\$&');

/** A clip reviewed in the browser (browser-clipper/): its Markdown as it came, a passage quoted and a page whole. */
function clipMarkdown(title, text, clip) {
  // Comments are how cards keep their own notes (kind, stance), so a page's text can't carry any.
  const body = text.trim().replace(/<!--/g, '&lt;!--');
  const credit = webCredit(clip);
  if (!clip.selection) return `# ${heading(title)}\n\nSource: ${credit}\n\n${body}\n`;
  let note = 1;
  while (body.includes(`[^${note}]`)) note++;
  return `# ${heading(title)}\n\n${body.split(/\r?\n/).map(line => ('> ' + line).trimEnd()).join('\n')}[^${note}]\n\n[^${note}]: ${credit}\n`;
}
const webCredit = clip => [clip.author && literalWebText(heading(clip.author)), `[${linkLabel(clip.title || clip.source)}](<${clip.source}>)`,
  clip.site && literalWebText(heading(clip.site)), clip.published && literalWebText(heading(clip.published))].filter(Boolean).join(', ') + '.';

export function captureMarkdown({ title, text, clip, source, page }) {
  if (clip?.direct) return clipMarkdown(title, text, clip);
  const hasCitation = Boolean(clip?.source || source);
  const quoted = clip?.selection || source;
  const original = clip?.source ? literalWebText(text.trim()) : text.trim();
  const body = quoted ? original.split(/\r?\n/).map(line => '> ' + line.trimEnd()).join('\n') : original;
  if (source?.typed && source.form === 'line') return `# ${heading(title)}\n\n${body}${body ? '\n\n' : ''}Source: ${typedCitation(source, page)}\n`
    + (source.link ? `Source card: ${source.link}\n` : '');
  const citation = source?.typed ? typedCitation(source, page) : source ? formatZoteroCitation(source, page) : clip?.source ? webCredit(clip) : '';
  return `# ${heading(title)}\n\n${body}${hasCitation && body ? '[^1]' : ''}${hasCitation && !body ? 'Source: ' : ''}${citation ? (body ? '\n\n[^1]: ' : '') + citation : ''}\n`;
}
