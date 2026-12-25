// Turns cards into a Typst job: the shared layout (electron/typst-layout.typ), its options, one
// Markdown file per card and their ids. A Typesetter compiles the job to PDF; the job itself is
// the same on every platform. Port of the Swift/Rust typesetter's preparation step.
import { habitFromMarkdown, habitTypst, printedCalloutLine } from './blocks.ts';
import { HEADER, legacyFilenameId, positionedTags } from './text.ts';

export type CardSize = '3x5' | '4x6';
/** Short and long side in inches. */
export const CARD_SIZES: Record<CardSize, [number, number]> = { '3x5': [3, 5], '4x6': [4, 6] };

export interface CardLayout {
  margin: number;
  dotGrid: boolean;
  justify: boolean;
  hyphenate: boolean;
  themeHeader: 'off' | 'left' | 'right';
  linkNumbers: boolean;
  /** Index card stock: '3x5' (the default) or '4x6'. */
  cardSize?: CardSize;
}

export const DEFAULT_LAYOUT: CardLayout = {
  margin: 3, dotGrid: false, justify: true, hyphenate: false, themeHeader: 'left', linkNumbers: true, cardSize: '3x5',
};

/** A link to an index subject, numbered when the subject has a Zettel ID. */
export interface SubjectLink {
  destination: string;
  label: string;
  title?: string | null;
  number?: string | null;
}

export type Page =
  | { kind: 'card'; portrait: boolean; fontSize: number }
  | { kind: 'document'; paper?: [number, number] }
  /** Just the content, on a transparent page cut to fit it: equations drawn in the editor. */
  | { kind: 'snippet'; fontSize?: number };

export interface JobCard {
  id: string;
  text: string;
  links?: SubjectLink[];
  /** Returns the job path an image was staged at, or null when it can't be shown. */
  image?(location: string): string | null;
}

export interface TypstJob {
  /** Source files by job-relative path; main.typ is the layout. */
  files: Record<string, string>;
  /** Binary files (staged images) by job-relative path. */
  binary?: Record<string, Uint8Array>;
  /** Drawings in black-and-white output still need a grayscale pass. */
  gray: boolean;
}

/** Compiles a job to PDF bytes; implemented per platform (WASM worker, native binary). */
export interface Typesetter {
  compile(job: TypstJob): Promise<Uint8Array>;
}

const CARD_ID = /^card_id:[ \t]*(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^#'"/\r\n]+(?:\/[A-Za-z0-9]+)*))[ \t]*(?:#[^\r\n]*)?$/m;
const INLINE_SOURCE = String.raw`\\.|` + '`+[^`\\n]*`+' + String.raw`|(!?)\[\[([^\]\n]+)\]\]|==([^=\n]+)==|!\[([^\]\n]*)\]\((<[^>\n]+>|[^)\s]+)\)`;
const INLINE = new RegExp(INLINE_SOURCE, 'g');
const PREVIEW_INLINE = new RegExp(`${INLINE_SOURCE}|(\\[[^\\]\\n]+\\]\\([ \\t]*)(<[^>\\n]+>|[^<>()\\s]+)([ \\t]*(?:"[^"\\n]*"|'[^'\\n]*')?[ \\t]*\\))`, 'g');
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const BACK_MARKER = /^[ \t]*%%[ \t]*back[ \t]*%%[ \t]*$/i;

export function portraitFrom(text: string, fallback: boolean): boolean {
  const header = HEADER.exec(text)?.[0];
  const value = header?.split(/\r?\n/).find(line => line.startsWith('orientation:'))?.slice('orientation:'.length).trim();
  if (!value) return fallback;
  return value.replace(/^['"]+|['"]+$/g, '').toLowerCase() === 'portrait';
}

function base64url(text: string): string {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const previewUrl = (kind: 'wiki' | 'url', target: string) => `cardify-preview://${kind}/${base64url(target)}`;

/** Removes the first body tag, which names the card's theme, and returns it. */
export function takeTheme(body: string): [string, string] | null {
  const first = positionedTags(body)[0];
  if (!first) return null;
  const [offset, name] = first;
  const end = offset + 1 + name.length;
  const startOfLine = body.lastIndexOf('\n', offset - 1) + 1;
  const newline = body.indexOf('\n', end);
  const endOfLine = newline < 0 ? body.length : newline + 1;
  let from: number, to: number;
  if (!body.slice(startOfLine, offset).trim() && !body.slice(end, endOfLine).trim()) {
    const before = body.slice(0, startOfLine);
    const extra = (!before || before.endsWith('\n\n')) && body.slice(endOfLine).startsWith('\n');
    [from, to] = [startOfLine, endOfLine + (extra ? 1 : 0)];
  } else {
    const extra = body.slice(0, offset).endsWith(' ') && body.slice(end).startsWith(' ');
    [from, to] = [offset, end + (extra ? 1 : 0)];
  }
  return [name, body.slice(0, from) + body.slice(to)];
}

/** Card Markdown for cmarker: wiki links resolved to titles (and preview actions), highlights,
 * staged images. Code spans, fences and indented code stay literal. Returns the Zettel ID too. */
export function prepare(text: string, id: string, interactive: boolean, links: SubjectLink[] = [],
  image: (location: string) => string | null = () => null): [string, string | null] {
  const end = HEADER.exec(text)?.[0].length ?? 0;
  const match = CARD_ID.exec(text.slice(0, end));
  let number = match ? (match[1] ?? match[2] ?? match[3]).trim() : null;
  if (!number) {
    const filename = id.split(/[/\\]/).pop() ?? id;
    const dot = filename.lastIndexOf('.');
    number = legacyFilenameId(dot < 0 ? filename : filename.slice(0, dot));
  }
  const source = text.slice(end).replace(/^[\r\n]+/, '').replaceAll('\r\n', '\n');
  // A habit tracker is laid out as Swift's weekly grid of drawn boxes, not a plain Markdown table.
  const habits = habitFromMarkdown(source);
  if (habits) return ['<!--raw-typst\n' + habitTypst(habits).replaceAll('-->', '--\u2060>') + '\n-->', number];
  const inline = interactive ? PREVIEW_INLINE : INLINE;
  let fence: [string, number] | null = null;
  const markdown = source.split('\n').map(line => {
    const marker = FENCE.exec(line);
    if (marker) {
      const run = marker[1];
      if (!fence) fence = [run[0], run.length];
      else if (run[0] === fence[0] && run.length >= fence[1] && !marker[2].trim()) fence = null;
      return line;
    }
    if (fence || line.startsWith('    ') || line.startsWith('\t')) return line;
    line = line.replace(/ \^nb-[\w-]+$/, '');
    // A flashcard's back marker prints as a divider between question and answer; other %% comments
    // (Obsidian's) are left off the card, except inside code spans (universal 1.0.19).
    if (BACK_MARKER.test(line)) return '\n***\n';
    if (line.includes('%%')) line = line.split(/(`+[^`\n]*`+)/).map((part, index) => index % 2 ? part : part.replace(/%%[^\n]*?%%/g, '')).join('');
    line = printedCalloutLine(line) ?? line;
    if (line.trimStart().startsWith('|') && !/^[ |:-]+$/.test(line)) {
      line = line.replace(/((?<!\\)\| *|(?<!\\)<br\s*\/?> *)(?:[-*+] +(?:\[([ xX])\] +)?)(?=[^|\s])/gi,
        (_, prefix, task) => prefix + (task == null ? '• ' : task === ' ' ? '☐ ' : '☑ '));
    }
    return line.replace(inline, (whole, bang, wiki, highlight, alt, location, linkStart, destination, linkEnd) => {
      if (wiki !== undefined && bang !== '!') {
        if (line.trimStart().startsWith('|')) wiki = wiki.replace('\\|', '|');
        const target = wiki.split('|')[0];
        const hash = target.indexOf('#');
        const [path, fragment] = hash < 0 ? [target, ''] : [target.slice(0, hash), target.slice(hash + 1)];
        const subject = links.find(link => link.destination === target.trim());
        let label: string;
        const pipe = wiki.indexOf('|');
        if (pipe >= 0) label = wiki.slice(pipe + 1);
        else {
          let name = path.split('/').pop() ?? path;
          if (name.toLowerCase().endsWith('.md')) name = name.slice(0, -3);
          name = subject?.title ?? name;
          label = fragment ? `${name}#${fragment}` : name;
        }
        label = label.replaceAll('[', '\\[').replaceAll(']', '\\]');
        let rendered = interactive ? `[${label}](${previewUrl('wiki', target)})` : label;
        const linkNumber = subject?.number;
        if (linkNumber && !subject.label.toLowerCase().includes(linkNumber.toLowerCase())) rendered += ` <kn>(${linkNumber})</kn>`;
        return rendered;
      }
      if (highlight !== undefined) return `<mark>${highlight}</mark>`;
      if (alt !== undefined) {
        const staged = image(location);
        if (staged) return `![${alt}](${staged})`;
        return alt ? `*[${alt}]*` : '';
      }
      if (destination !== undefined && interactive) {
        const bare = destination.startsWith('<') && destination.endsWith('>') ? destination.slice(1, -1) : destination;
        return `${linkStart}${previewUrl('url', bare)}${linkEnd}`;
      }
      return whole;
    });
  }).join('\n');
  // Enter leaves a pending task at the end of a list. Keep it in the editor only.
  if (!fence && markdown.includes('[ ]')) {
    const lines = markdown.split('\n');
    let i = lines.length - 1;
    while (i >= 0 && !lines[i].trim()) i--;
    while (i >= 0 && /^ {0,3}[-+*][ \t]+\[ \][ \t]*$/.test(lines[i])) lines[i--] = '';
    return [lines.join('\n'), number];
  }
  return [markdown, number];
}

/** Rewrites complete ```typst fences as raw Typst drawings. Reports whether any drawing remains. */
export function drawings(markdown: string): [string, boolean] {
  const raw = () => markdown.includes('<!--raw-typst\n');
  if (!markdown.includes('```typst') && !markdown.includes('~~~typst')) return [markdown, raw()];
  let active: { open: string; drawing: [number, number] | null } | null = null;
  let result = '';
  let offset = 0;
  let last = 0;
  for (const line of markdown.split(/(?<=\n)/)) {
    const start = offset;
    offset += line.length;
    const plain = line.endsWith('\n') ? line.slice(0, -1) : line;
    const marker = FENCE.exec(plain);
    if (!marker) continue;
    const [, run, suffix] = marker;
    if (active) {
      if (run.startsWith(active.open) && !suffix.replace(/^[ \t]+|[ \t]+$/g, '')) {
        if (active.drawing && run === active.open && plain.startsWith(run)) {
          const [header, content] = active.drawing;
          result += markdown.slice(last, header) + '<!--raw-typst\n' + markdown.slice(content, start).replaceAll('-->', '--⁠>') + '-->';
          last = start + plain.length;
        }
        active = null;
      }
    } else {
      const isDrawing = run.length === 3 && plain.startsWith(run) && suffix.replace(/[ \t]+$/, '') === 'typst';
      active = { open: run, drawing: isDrawing ? [start, offset] : null };
    }
  }
  if (last === 0) return [markdown, raw()];
  return [result + markdown.slice(last), true];
}

const GRAPHICS = (color: boolean) => `#import "@preview/cetz:0.5.2"
${color ? '#import "@preview/cetz-plot:0.1.4": plot, chart' : '#import "kplot.typ" as plot\n#import "@preview/cetz-plot:0.1.4": chart'}
#import "@preview/fletcher:0.6.0" as fletcher: diagram, node, edge
#let graphics = (cetz: cetz, plot: plot, chart: chart, fletcher: fletcher, diagram: diagram, node: node, edge: edge)`;

const marginPoints = (margin: number) => (margin === 2 ? 18 : margin === 4 ? 36 : 27);

/** Builds the job for one or more cards. `darkPlot` is dark-plot.typ, used for black-and-white plots. */
export function buildJob(cards: JobCard[], page: Page, color: boolean, layout: CardLayout, layoutSource: string,
  darkPlot: string, options: { interactive?: boolean; images?: { names: Array<Map<string, string>>; binary: Record<string, Uint8Array> } } = {}): TypstJob {
  if (!cards.length) throw new Error('There are no cards to print.');
  const themeHeader = page.kind === 'card' ? layout.themeHeader : 'off';
  let pageSpec: string, fontSize: number, background = 'none';
  if (page.kind === 'card') {
    const [short, long] = CARD_SIZES[layout.cardSize ?? '3x5'] ?? CARD_SIZES['3x5'];
    const [width, height] = page.portrait ? [short, long] : [long, short];
    const margin = marginPoints(layout.margin);
    const inset = 2 * margin;
    if (layout.dotGrid) background = `place(top + left, dx: ${margin}pt, dy: ${margin}pt, rect(width: 100% - ${inset}pt, height: 100% - ${inset}pt, stroke: none, fill: tiling(size: (12pt, 12pt), place(dx: 2.55pt, dy: 2.55pt, circle(radius: 0.45pt, fill: cmyk(0%, 0%, 0%, 28%))))))`;
    pageSpec = `width: ${width}in, height: ${height}in, margin: ${margin}pt`;
    fontSize = Math.min(36, Math.max(6, Math.round(page.fontSize) || 11));
  } else if (page.kind === 'snippet') {
    pageSpec = 'width: auto, height: auto, margin: 2pt, fill: none';
    fontSize = Math.min(36, Math.max(6, Math.round(page.fontSize ?? 16)));
  } else {
    const dimensions = page.paper ? `width: ${page.paper[0]}pt, height: ${page.paper[1]}pt` : 'width: 5.5in, height: auto';
    pageSpec = `${dimensions}, margin: (x: 0.45in, y: 0.4in)`;
    fontSize = 11;
  }
  const flow = layout.justify
    ? 'justify: true, justification-limits: (spacing: (min: 80%, max: 150%), tracking: (min: -0.012em, max: 0.025em))'
    : 'justify: false,';
  let config = `
#let card-page = (${pageSpec})
#let card-background = ${background}
#let card-size = ${fontSize}pt
#let card-flow = (${flow})
#let card-hyphenate = ${layout.hyphenate}
#let card-snippet = ${page.kind === 'snippet'}
#let accent = ${color ? 'rgb("#6b40c2")' : 'cmyk(0%, 0%, 0%, 100%)'}
#let marker = ${color ? 'rgb("#fff3a0")' : 'cmyk(0%, 0%, 0%, 18%)'}
`;
  const files: Record<string, string> = {};
  const ids: Array<{ id: string | null; theme: string | null; themeRight: boolean }> = [];
  let graphics = false;
  cards.forEach((card, index) => {
    const links = (card.links ?? []).map(link => (layout.linkNumbers ? link : { ...link, number: null }));
    let theme: [string, string] | null = null;
    if (themeHeader !== 'off') {
      const end = HEADER.exec(card.text)?.[0].length ?? 0;
      const taken = takeTheme(card.text.slice(end).replaceAll('\r\n', '\n'));
      if (taken) theme = [taken[0], card.text.slice(0, end) + taken[1]];
    }
    const [prepared, number] = prepare(theme?.[1] ?? card.text, card.id, Boolean(options.interactive), links,
      card.image ?? (location => options.images?.names[index]?.get(location) ?? null));
    const [markdown, drawing] = drawings(prepared);
    graphics ||= drawing;
    files[`card-${index}.md`] = markdown;
    ids.push({ id: number, theme: theme?.[0] ?? null, themeRight: themeHeader === 'right' });
  });
  if (graphics) {
    config += GRAPHICS(color);
    if (!color) files['kplot.typ'] = darkPlot;
  } else config += '#let graphics = (:)';
  files['main.typ'] = layoutSource;
  files['layout-options.typ'] = config;
  files['ids.json'] = JSON.stringify(ids);
  return { files, binary: options.images?.binary ?? {}, gray: graphics && !color };
}
