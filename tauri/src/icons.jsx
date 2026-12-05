import React from 'react';

// Each glyph uses the same 20-point grid and rounded stroke.
const frame = 'M4.5 3.5h11a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z';
const folder = 'M2.5 7V5.5A1.5 1.5 0 0 1 4 4h4l2 2h6a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 16 16H4a1.5 1.5 0 0 1-1.5-1.5Z';
const star = 'm10 2.5 2.2 4.7 5.2.7-3.8 3.6.9 5.2-4.5-2.5-4.5 2.5.9-5.2-3.8-3.6 5.2-.7Z';
const printer = 'M5.5 7V3.5h9V7m-9 7H4a1.5 1.5 0 0 1-1.5-1.5v-4A1.5 1.5 0 0 1 4 7h12a1.5 1.5 0 0 1 1.5 1.5v4A1.5 1.5 0 0 1 16 14h-1.5m-9-2h9v5h-9Zm8.75-2.5h.6';
const left = frame + 'M7 3.5v13';
const right = frame + 'M13 3.5v13';
const close = 'm5.5 5.5 9 9m0-9-9 9';
const forward = 'm8 5.5 4.5 4.5L8 14.5';
const books = 'M3.5 4h3.3v12h-3.3Zm3.3 0h3.3v12H6.8Zm4.8 1.2 3.2-.9 3.1 11.1-3.2.9Z';
const paths = {
  cards: 'M4.5 6.5h10a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 3 15V8a1.5 1.5 0 0 1 1.5-1.5ZM6 3.5h10a1.5 1.5 0 0 1 1.5 1.5v8M6 10h7m-7 3h5',
  clock: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-7-4v4l2.5 1.8',
  star, starFill: star, printer, printerFill: printer,
  media: frame + 'M3 13.5l4-4 4 3 2.5-2.5 4 4m-4.5-7h.01',
  preview: 'M2 10s3-5.5 8-5.5 8 5.5 8 5.5-3 5.5-8 5.5S2 10 2 10Zm10.5 0a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
  search: 'M13.5 8.5a5 5 0 1 1-10 0 5 5 0 0 1 10 0Zm-1.2 3.5 4.2 4.3',
  boards: 'M3.5 3.5h5v5h-5Zm8 0h5v5h-5Zm-8 8h5v5h-5Zm8 0h5v5h-5Z',
  index: 'M4 4h12v12H4Zm3 3h.01M9 7h4M7 10h.01M9 10h4M7 13h.01M9 13h4',
  bibliography: 'M10 6c-2-2-4.5-2-7-1v10c2.5-1 5-.8 7 1 2-1.8 4.5-2 7-1V5c-2.5-1-5-1-7 1Zm0 0v10',
  refresh: 'M16.8 8A7 7 0 0 0 4.2 5.7L3 8m0-4.5V8h4.5M3.2 12a7 7 0 0 0 12.6 2.3L17 12m0 4.5V12h-4.5',
  undo: 'M7 4 3 8l4 4M3 8h9a4 4 0 0 1 0 8h-2',
  settings: 'M3 5h6m0 0h8M3 10h14M3 15h14M9 3.5v3m4 2v3m-6 2v3',
  split: frame + 'M10 3.5v13',
  inspector: right, sidebarLeft: left, previewRight: right, previewLeft: left,
  outline: 'M3.5 5.5h2m3 0h8M5 10h2m3 0h6.5M5 14.5h2m3 0h6.5',
  focus: 'M7 3.5H3.5V7m9.5-3.5h3.5V7m0 6v3.5H13m-6 0H3.5V13m6.5-4.7a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4Z',
  fullscreen: 'M3.5 8V3.5H8m4 0h4.5V8m0 4v4.5H12m-4 0H3.5V12',
  plus: 'M10 4.5v11m-5.5-5.5h11', close, clear: close,
  share: 'M10 12V2.5M6.8 5.7 10 2.5l3.2 3.2M6.5 8.5H4v9h12v-9h-2.5',
  sort: 'M5 15V5M2.7 7.3 5 5l2.3 2.3M15 5v10m-2.3-2.3L15 15l2.3-2.3',
  folder, folderFill: folder, research: books, zotero: books,
  zettel: 'M8 3.5 6 16.5m8-13-2 13M4 8h12M3 12h12',
  quick: 'm10.8 2.5-6.3 8.6H9L8 17.5l7.5-9.1h-4.7Z',
  exposition: 'M5 2.5h6l4 4v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1Zm6 0v4h4m-8 4h5m-5 3h5',
  draft: 'M9 4H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-4m-9 3 .8-3.6 7-7a1.6 1.6 0 0 1 2.2 2.2l-7 7Z',
  promote: 'M11 4h5v5m0-5-7 7m7 0v3.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 4 14.5v-9A1.5 1.5 0 0 1 5.5 4H9',
  branch: 'M6 3v14m0-5c0-4 2-5 6-5h3m-2.5-2.5L15 7l-2.5 2.5',
  continue: 'M10 3.5v12m-4-4 4 4 4-4',
  quote: 'M7 7H4v4h3c0 1.7-1 2.8-3 3m11-7h-3v4h3c0 1.7-1 2.8-3 3',
  tag: 'M3.5 4h6l7 7-5.5 5.5-7.5-7.5Zm3 3h.01',
  workspaces: frame + 'M2.5 7h15M10 7v9.5',
  chevron: 'm5.5 8 4.5 4.5L14.5 8',
  disclosure: forward, forward, back: 'M12 5.5 7.5 10l4.5 4.5',
  check: 'm4.5 10 3.5 3.5 7.5-7.5',
  rectangle: frame, previewBelow: frame + 'M2.5 12.5h15',
  more: 'M5 10h.01M10 10h.01M15 10h.01',
  moreCircle: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-11 0h.01m4 0h.01m4 0h.01',
  stack: 'm3 7 7-3.5L17 7l-7 3.5Zm0 3.5 7 3.5 7-3.5M3 14l7 3.5 7-3.5',
  minus: 'M4.5 10h11', grip: 'M8 5h.01M12 5h.01M8 10h.01M12 10h.01M8 15h.01M12 15h.01',
  openBeside: frame + 'M9 3.5v13m4.3-8.5v4m-2-2h4',
  hideLibrary: left + 'm13.5 7.5-2.5 2.5 2.5 2.5',
  showLibrary: left + 'm11 7.5 2.5 2.5-2.5 2.5',
  mark: 'm5 10 6-6 4 4-6 6Zm1 1-2 2v2h2l2-2m-4 4h12',
  bullet: 'M4 5.5h.01M4 10h.01M4 14.5h.01m3-9h9m-9 4.5h9m-9 4.5h9',
  numbered: 'M3 5h1v3m-1 4a1 1 0 1 1 2 0c0 1-2 2-2 3h2m3-8h8m-8 7h8',
  task: 'M3.5 6h5v5h-5Zm1-1 1.7 2 3.3-4m2 4h5m-5 4h5m-13 4h13',
  link: 'm8.2 7 2.5-2.5a3.3 3.3 0 0 1 4.7 4.7l-2.5 2.5m-1.1 1.3-2.5 2.5a3.3 3.3 0 0 1-4.7-4.7l2.5-2.5m.5 4.1 4.8-4.8',
  web: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-7-7c-4 4-4 10 0 14m0-14c4 4 4 10 0 14m-7-7h14',
  copy: 'M8 7h7a1.5 1.5 0 0 1 1.5 1.5V15a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 15V8.5A1.5 1.5 0 0 1 8 7ZM4 13A1.5 1.5 0 0 1 2.5 11.5V5A1.5 1.5 0 0 1 4 3.5h7A1.5 1.5 0 0 1 12.5 5',
};

const fill = name => name === 'starFill' || name === 'folderFill' ? 'currentColor' : 'none';
const width = name => ['more', 'grip'].includes(name) ? '2' : '1.45';

export function Glyph({ name, size = 18, className, title }) {
  if (!Object.hasOwn(paths, name)) return null;
  return <svg className={className} width={size} height={size} viewBox="0 0 20 20" fill={fill(name)}
    stroke="currentColor" strokeWidth={width(name)} strokeLinecap="round" strokeLinejoin="round"
    aria-hidden={title ? undefined : true} role={title ? 'img' : undefined} aria-label={title}>
    {title && <title>{title}</title>}
    <path d={paths[name]} />
  </svg>;
}

export function selectionGlyph(name) {
  if (!Object.hasOwn(paths, name)) return null;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [key, value] of Object.entries({ width: '15', height: '15', viewBox: '0 0 20 20',
    fill: fill(name), stroke: 'currentColor', 'stroke-width': width(name), 'stroke-linecap': 'round',
    'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(key, value);
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', paths[name]);
  svg.append(path);
  return svg;
}
