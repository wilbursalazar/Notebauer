// A card's Markdown drawn for reading: flashcard faces. It is parsed by the editor's own parser and marks, so a list,
// table, picture or underline looks on a flashcard as it does on the card. Math is drawn by the same Typst engine as
// the editor and the printed card (mathImage), in the theme's ink.
import React, { useEffect, useState } from 'react';
import { markdownLanguage } from '@codemirror/lang-markdown';
import { FOUND, GAP } from '@notebauer/core/flashcards.ts';
import { SOUND_FORMATS } from '@notebauer/core/flashcard-cards.ts';
import { inlineSyntax } from '../shared/live-editor.mjs';
import { invoke } from './backend.js';
import { imageUrl, mathImage } from './math-image.js';
import { CoveredPicture } from './picture-covers.jsx';

// A flashcard's blank, and the words it hid, stand between private characters: whatever is next to them, they stay whole.
const UNMARK = new RegExp(`[${GAP.join('')}${FOUND.join('')}]`, 'g');
const blankSyntax = { defineNodes: ['FlashGap', 'FlashFound'], parseInline: [{ name: 'FlashBlank', before: 'Escape', parse(cx, next, at) {
  const kind = next === GAP[0].charCodeAt(0) ? GAP : next === FOUND[0].charCodeAt(0) ? FOUND : null;
  const length = kind ? cx.slice(at, cx.end).indexOf(kind[1]) : -1;
  if (length < 0) return -1;
  return cx.addElement(cx.elt(kind === GAP ? 'FlashGap' : 'FlashFound', at, at + length + 1, cx.parser.parseInline(cx.slice(at + 1, at + length), at + 1)));
} }] };
const parser = markdownLanguage.parser.configure([{ remove: ['Subscript', 'Superscript', 'Emoji'] }, inlineSyntax, blankSyntax]);
const drawnMath = new Map();

function MathImage({ markdown, display }) {
  const [drawn, setDrawn] = useState(null);
  useEffect(() => {
    let pending = drawnMath.get(markdown);
    if (!pending) {
      pending = mathImage(markdown).catch(error => ({ error: String(error?.message ?? error) }));
      drawnMath.set(markdown, pending);
      if (drawnMath.size > 300) drawnMath.delete(drawnMath.keys().next().value);
    }
    let live = true;
    void pending.then(result => { if (live) setDrawn(result); });
    return () => { live = false; };
  }, [markdown]);
  const Tag = display ? 'div' : 'span';
  if (drawn?.error) return <Tag className={`${display ? 'nb-math-block' : 'nb-math-inline'} nb-math-error`} title={drawn.error}><span className="nb-math-image">{markdown}</span></Tag>;
  const style = drawn ? { width: `${drawn.width / 16}em`, height: `${drawn.height / 16}em`, maskImage: `url("${drawn.url}")`, WebkitMaskImage: `url("${drawn.url}")` } : undefined;
  return <Tag className={`${display ? 'nb-math-block flash-math-block' : 'nb-math-inline'}${drawn ? '' : ' nb-math-loading'}`} data-math={markdown}>
    <span className="nb-math-image" style={style} role="img" aria-label={markdown} />
  </Tag>;
}

function Picture({ source, location, label, covers }) {
  const [url, setUrl] = useState(undefined);
  useEffect(() => {
    let live = true;
    void imageUrl(source, location).then(found => { if (live) setUrl(found); });
    return () => { live = false; };
  }, [source, location]);
  if (url === null) return <span className="flash-missing">{label || 'Picture'} (not found)</span>;
  if (url && covers) return <CoveredPicture url={url} label={label} covers={covers} />;
  return url ? <img src={url} alt={label} draggable={false} /> : null;
}

let playing = null;
async function playSound(source, location) {
  playing?.stop();
  playing = null;
  const found = await invoke('sound_data', { id: source, location });
  if (!found) throw new Error('This recording isn’t in the vault any more.');
  const context = new AudioContext();
  const node = context.createBufferSource();
  node.buffer = await context.decodeAudioData(new Uint8Array(found.bytes).buffer);
  node.connect(context.destination);
  node.onended = () => { void context.close(); if (playing === node) playing = null; };
  playing = node;
  node.start();
}
function Sound({ source, location, label }) {
  const [problem, setProblem] = useState('');
  return <button type="button" className="flash-sound" title={problem || label} aria-label={`Play ${label}`}
    onClick={event => { event.stopPropagation(); event.currentTarget.blur(); playSound(source, location).then(() => setProblem(''), error => setProblem(error.message)); }}>
    {problem ? '⚠︎' : <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M3 1.6v8.8L10.4 6z" fill="currentColor" /></svg>}</button>;
}

// Links on a card face: a click follows them like the editor does; resting on one shows the app's link preview (LinkPeek).
export const OpenLink = React.createContext(null);
function FaceLink({ target, wiki, children }) {
  const open = React.useContext(OpenLink);
  return <a href="#" className="flash-wiki flash-link" data-live-destination={target} data-live-wiki={String(wiki)}
    onClick={event => { event.preventDefault(); event.stopPropagation(); open?.(target, wiki, event.currentTarget.closest('[data-live-source]')?.dataset.liveSource ?? null); }}>{children}</a>;
}

const TAGS = { Paragraph: 'p', Blockquote: 'blockquote', BulletList: 'ul', ListItem: 'li', Emphasis: 'em', StrongEmphasis: 'strong',
  MarkedText: 'mark', StruckText: 's', Strikethrough: 's', UnderlineText: 'u', SupText: 'sup', SubText: 'sub', FootnoteRef: 'sup' };
const MARKS = new Set(['VaultMark', 'EmphasisMark', 'StrikethroughMark', 'HeaderMark', 'QuoteMark', 'ListMark', 'CodeMark', 'LinkMark', 'TableDelimiter']);

function draw(text, source, covers) {
  let serial = 0, covered = covers; // the first picture on its own line has them
  const lines = value => value.replace(UNMARK, '').split('\n').flatMap((line, i) => i ? [<br key={`b${serial++}`} />, line.replace(/^[ \t]+/, '')] : [line]);
  /** What a node holds, with the plain words between its children; `from` and `to` narrow it to a link's label. */
  const inside = (node, from = node.from, to = node.to) => {
    const out = [];
    let at = from;
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.to <= from || child.from >= to) continue;
      if (child.from > at) out.push(...lines(text.slice(at, child.from)));
      const drawn = render(child);
      if (drawn != null) out.push(drawn);
      at = child.to;
    }
    if (at < to) out.push(...lines(text.slice(at, to)));
    return out;
  };
  /** Block containers hold only blocks: what lies between them is white space. */
  const blocks = node => {
    const out = [];
    for (let child = node.firstChild; child; child = child.nextSibling) { const drawn = render(child); if (drawn != null) out.push(drawn); }
    return out;
  };
  const trimmed = node => {
    let { from, to } = node;
    for (let child = node.firstChild; child; child = child.nextSibling) if (child.name === 'HeaderMark') { if (child.from === node.from) from = child.to; else to = child.from; }
    while (/\s/.test(text[from] ?? '')) from++;
    while (to > from && /\s/.test(text[to - 1])) to--;
    return inside(node, from, to);
  };
  const render = node => {
    const { name, from, to } = node;
    const key = `n${serial++}`;
    if (MARKS.has(name)) return null;
    if (name === 'BulletList' || name === 'Blockquote') return React.createElement(TAGS[name], { key }, blocks(node));
    if (name === 'ListItem') {
      // A one-line item is its words, not a paragraph.
      const parts = blocks(node);
      return <li key={key}>{parts.map(part => part.type === 'p' && parts.filter(other => other.type === 'p').length === 1 ? <React.Fragment key={part.key}>{part.props.children}</React.Fragment> : part)}</li>;
    }
    if (name === 'OrderedList') return <ol key={key} start={Number.parseInt(text.slice(from, from + 12), 10) || 1}>{blocks(node)}</ol>;
    if (/^(ATX|Setext)Heading/.test(name)) return React.createElement(`h${Math.min(4, Number(name.at(-1)) + 1)}`, { key }, trimmed(node));
    if (name === 'HorizontalRule') return <hr key={key} />;
    if (name === 'FencedCode' || name === 'CodeBlock') {
      const code = node.getChildren('CodeText').map(part => text.slice(part.from, part.to)).join('');
      return <pre key={key}><code>{code.replace(UNMARK, '')}</code></pre>;
    }
    if (name === 'Table') {
      const cells = (row, Cell) => {
        // An empty cell has no node of its own: the bars say how many there are.
        const out = [];
        const inner = text.slice(row.from, row.to);
        const own = row.getChildren('TableCell');
        const bars = [...inner.matchAll(/(?<!\\)\|/g)].map(match => row.from + match.index);
        const edges = [row.from - (inner.startsWith('|') ? 0 : 1), ...bars.slice(inner.startsWith('|') ? 1 : 0), ...(inner.trimEnd().endsWith('|') ? [] : [row.to])];
        for (let i = 1; i < edges.length; i++) {
          const cell = own.find(item => item.from > edges[i - 1] && item.to <= edges[i]);
          out.push(<Cell key={i}>{cell && inside(cell)}</Cell>);
        }
        return out;
      };
      const header = node.getChild('TableHeader');
      return <table key={key}><thead><tr>{cells(header, 'th')}</tr></thead>
        <tbody>{node.getChildren('TableRow').map((row, i) => <tr key={i}>{cells(row, 'td')}</tr>)}</tbody></table>;
    }
    if (name === 'Task') return <span key={key} className="flash-task">{/\[[xX]\]/.test(text.slice(from, from + 3)) ? '☑' : '☐'}{inside(node, from + 3)}</span>;
    if (name === 'FlashGap' || name === 'FlashFound') return <span key={key} className={name === 'FlashGap' ? 'flash-gap' : 'flash-found'}>{inside(node, from + 1, to - 1)}</span>;
    if (name === 'InlineCode') return <code key={key}>{text.slice(from, to).replace(/^`+ ?| ?`+$/g, '').replace(UNMARK, '')}</code>;
    if (name === 'MathText') return <MathImage key={key} markdown={text.slice(from, to).replace(UNMARK, '')} display={text.startsWith('$$', from)} />;
    if (name === 'SmallCapsText') return <span key={key} className="nb-smallcaps">{inside(node)}</span>;
    if (name === 'WikiLink') {
      const [target, label] = text.slice(from + 2, to - 2).split('|');
      return <FaceLink key={key} target={target.trim()} wiki>{(label ?? target).trim()}</FaceLink>;
    }
    if (name === 'Image' || name === 'Link') {
      const url = node.getChild('URL'), marks = node.getChildren('LinkMark');
      if (!url) return <React.Fragment key={key}>{lines(text.slice(from, to))}</React.Fragment>;
      const location = text.slice(url.from, url.to).replace(/^<|>$/g, '');
      const label = text.slice(marks[0].to, marks[1].from);
      if (name === 'Image') {
        const mine = covered && /(^|\n)[ \t]*$/.test(text.slice(0, from)) && /^[ \t]*(\n|$)/.test(text.slice(to)) ? covered : undefined;
        if (mine) covered = undefined;
        return <Picture key={key} source={source} location={location} label={label} covers={mine} />;
      }
      if (!/^[a-z][a-z\d+.-]*:/i.test(location) && location.split('.').pop().toLowerCase() in SOUND_FORMATS) return <Sound key={key} source={source} location={location} label={label.replace(/^▶\s*/, '')} />;
      return <FaceLink key={key} target={location} wiki={false}>{inside(node, marks[0].to, marks[1].from)}</FaceLink>;
    }
    if (name === 'URL' || name === 'Autolink') {
      const target = text.slice(from, to).replace(/^<|>$/g, '');
      return <FaceLink key={key} target={target} wiki={false}>{target}</FaceLink>;
    }
    if (name === 'HardBreak') return <br key={key} />;
    if (name === 'Escape') return text.slice(from + 1, to);
    if (name === 'HTMLTag' && /^<br\s*\/?>$/i.test(text.slice(from, to))) return <br key={key} />;
    if (name === 'HTMLBlock' || name === 'LinkReference') return <p key={key}>{lines(text.slice(from, to))}</p>;
    if (name === 'Comment' || name === 'CommentBlock') return null;
    if (name === 'Entity' || name === 'HTMLTag') return text.slice(from, to);
    return React.createElement(TAGS[name] ?? 'span', { key }, inside(node));
  };
  return blocks(parser.parse(text).topNode);
}

export const CardFace = React.memo(function CardFace({ text, source, covers }) {
  // Display math can run over several lines, which the inline parser doesn't read.
  const parts = String(text ?? '').trim().split(/^[ \t]*(\$\$[^$]+?\$\$)[ \t]*$/m);
  return <div className="flash-face" data-live-source={source ?? undefined}>
    {parts.map((part, i) => i % 2 ? <MathImage key={i} markdown={part.replace(UNMARK, '')} display /> : part.trim() && <React.Fragment key={i}>{draw(part.replace(/^\n+|\s+$/g, ''), source, covers)}</React.Fragment>)}
  </div>;
});
