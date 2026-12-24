import React from 'react';

// One family: a 20-point grid, glyphs drawn inside 3–17, a 1.5-point rounded stroke, as few lines as say the thing.
const frame = 'M5.5 4h9A2.5 2.5 0 0 1 17 6.5v7a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 3 13.5v-7A2.5 2.5 0 0 1 5.5 4Z';
const folder = 'M3 6.5a2 2 0 0 1 2-2h2.6a1.5 1.5 0 0 1 1.06.44L10 6.3h5a2 2 0 0 1 2 2v5.2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z';
const star = 'M10 3.4l1.96 3.97 4.38.64-3.17 3.09.75 4.36L10 13.4l-3.92 2.06.75-4.36-3.17-3.09 4.38-.64Z';
const printer = 'M6 8V4.75A.75.75 0 0 1 6.75 4h6.5a.75.75 0 0 1 .75.75V8M6 13.5H5a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v1.5a2 2 0 0 1-2 2h-1M6.5 11.5h7V16h-7Z';
const left = frame + 'M8 4v12';
const right = frame + 'M12 4v12';
const close = 'M6 6l8 8m0-8-8 8';
const forward = 'M8.5 5.5 13 10l-4.5 4.5';
const books = 'M4.5 4H7v12H4.5Zm2.5 0h3v12H7Zm4.4 1.1 2.4-.65 3.1 11.1-2.4.65Z';
const paths = {
  importCard: 'M10 2.5v10m-4-4 4 4 4-4M3 12v3.5A1.5 1.5 0 0 0 4.5 17h11a1.5 1.5 0 0 0 1.5-1.5V12',
  exportCard: 'M10 12.5v-10m-4 4 4-4 4 4M3 12v3.5A1.5 1.5 0 0 0 4.5 17h11a1.5 1.5 0 0 0 1.5-1.5V12',
  cards: 'M4.5 7h9A1.5 1.5 0 0 1 15 8.5v6a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 3 14.5v-6A1.5 1.5 0 0 1 4.5 7ZM6 4h9.5A1.5 1.5 0 0 1 17 5.5V12',
  // Unfiled: cards standing in a box, not put away yet.
  unfiled: 'M4.75 9h10.5a1.25 1.25 0 0 1 1.25 1.4l-.6 4.75A1.5 1.5 0 0 1 14.4 16.5H5.6a1.5 1.5 0 0 1-1.5-1.35L3.5 10.4A1.25 1.25 0 0 1 4.75 9ZM4.75 6h10.5M6.25 3h7.5',
  bolt: 'M11.8 1.5 3.6 11h5.6l-1.4 7.5L16.4 8.3h-5.6l1-6.8Z',
  writingHistory: 'M3 5h14v12H3ZM6 3v4m8-4v4M3 9h14M6.5 12h.4m3 0h.4m3 0h.4M6.5 14.5h.4m3 0h.4',
  clock: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM10 6.5V10l2.5 1.5',
  inbox: 'M3 11.5 5 4.8A1 1 0 0 1 6 4h8a1 1 0 0 1 1 .8l2 6.7V15a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Zm0 0h4l1 2h4l1-2h4',
  star, starFill: star, printer, printerFill: printer,
  media: 'M15.8 9.4l-6 6a3.6 3.6 0 0 1-5.1-5.1l6.4-6.4a2.4 2.4 0 0 1 3.4 3.4l-6.3 6.3a1.2 1.2 0 0 1-1.7-1.7l5.6-5.6',
  search: 'M14 9a5 5 0 1 1-10 0 5 5 0 0 1 10 0Zm-1.46 3.54L16.5 16.5',
  boards: 'M4 5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1Zm7 0a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1Zm-7 7a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1Zm7 0a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1Z',
  // Maps: a mind map, one idea in the middle, branches curving off it (Wilbur chose it, 24 Dec).
  mindmap: 'M13 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM4.35 5a0.6 0.6 0 1 1-1.2 0 0.6 0.6 0 0 1 1.2 0ZM16.85 4.25a0.6 0.6 0 1 1-1.2 0 0.6 0.6 0 0 1 1.2 0ZM17.1 13.5a0.6 0.6 0 1 1-1.2 0 0.6 0.6 0 0 1 1.2 0ZM5.6 16.25a0.6 0.6 0 1 1-1.2 0 0.6 0.6 0 0 1 1.2 0ZM4.4 5C6.5 5 7.2 6.2 7.9 7.9M15.6 4.25C13.3 4.25 12.5 5.6 11.7 7.5M15.9 13.5C14.3 13.5 13.4 12.7 12.6 11.6M5.6 16.25C7.4 16 8.2 14.6 8.8 12.8',
  flashcards: 'M6 4.5h10.5a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1ZM2.5 7v8.5a1 1 0 0 0 1 1H14M8 9.5h6.5M8 12h4',
  debate: 'M10 3.5v13M6.5 16.5h7M4 6.5h12M4 6.5 2.25 11a1.75 1.75 0 0 0 3.5 0Zm12 0L14.25 11a1.75 1.75 0 0 0 3.5 0Z',
  index: 'M5.5 3.5h9a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1ZM8 7.5h4.5M8 10.5h4.5',
  bibliography: 'M10 5.5C8.5 4.3 6.3 4 3.5 4.5v10c2.8-.5 5 0 6.5 1 1.5-1 3.7-1.5 6.5-1v-10c-2.8-.5-5-.2-6.5 1Zm0 0v10',
  refresh: 'M16 10a6 6 0 1 1-1.2-3.6M15.5 3.5V7H12',
  settings: 'M15.23 8.66L16.91 8.86L16.91 11.14L15.23 11.34L14.65 12.75L15.69 14.08L14.08 15.69L12.75 14.65L11.34 15.23L11.14 16.91L8.86 16.91L8.66 15.23L7.25 14.65L5.92 15.69L4.31 14.08L5.35 12.75L4.77 11.34L3.09 11.14L3.09 8.86L4.77 8.66L5.35 7.25L4.31 5.92L5.92 4.31L7.25 5.35L8.66 4.77L8.86 3.09L11.14 3.09L11.34 4.77L12.75 5.35L14.08 4.31L15.69 5.92L14.65 7.25ZM12.25 10a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Z',
  split: frame + 'M10 4v12',
  inspector: right, sidebarLeft: left, previewRight: right, previewLeft: left,
  outline: 'M4 6h.01M7 6h9M6.5 10h.01M9.5 10h6.5M6.5 14h.01M9.5 14h6.5',
  // Research Desk: an open book with a reading lamp over it.
  desk: 'M3.5 16.5c2-.9 4.2-.9 6.5 0 2.3-.9 4.5-.9 6.5 0v-5c-2-.9-4.2-.9-6.5 0-2.3-.9-4.5-.9-6.5 0v5ZM10 11.5v5M12.5 3.5l3 2.2M15.5 5.7l-1.6 2.1M12.5 3.5 11 8.2',
  focus: 'M4 7.5V5a1 1 0 0 1 1-1h2.5m5 0H15a1 1 0 0 1 1 1v2.5m0 5V15a1 1 0 0 1-1 1h-2.5m-5 0H5a1 1 0 0 1-1-1v-2.5M11.5 10a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z',
  fullscreen: 'M11.5 4H16v4.5M8.5 16H4v-4.5M16 4l-4.5 4.5M4 16l4.5-4.5',
  plus: 'M10 4.5v11M4.5 10h11', close, clear: close,
  sort: 'M6.5 15.5v-11M4 7l2.5-2.5L9 7m4.5-2.5v11M11 13l2.5 2.5L16 13',
  bookClosed: 'M5 15.5V4.8A1.8 1.8 0 0 1 6.8 3H16v11H6.5a1.5 1.5 0 0 0 0 3H16m-1-3v3M8 3v11',
  bookOpen: 'M10 5Q6 2.5 2 4v12q4-1.5 8 1 4-2.5 8-1V4q-4-1.5-8 1v12',
  folder, folderFill: folder, research: books, zotero: books,
  zettel: 'M8.5 4 7 16m6-12-1.5 12M4.5 7.5h11m-12 5h11',
  quick: 'M11 3 5 11h4.5L9 17l6-8h-4.5Z',
  // A fountain pen nib: writing at length.
  exposition: 'M12.2 3.2l4.6 4.6-1.9 1.9c.3 3-1 4.9-3.9 5.7L3.6 16.4l1-7.4c.8-2.9 2.7-4.2 5.7-3.9ZM3.6 16.4l4.6-4.6M10.6 10.6a1.2 1.2 0 1 1-1.7-1.7 1.2 1.2 0 0 1 1.7 1.7Z',
  draft: 'M9.5 4.5H6a2 2 0 0 0-2 2V14a2 2 0 0 0 2 2h7.5a2 2 0 0 0 2-2v-3.5M8 12l.6-2.6 6.2-6.2a1.4 1.4 0 0 1 2 2l-6.2 6.2Z',
  promote: 'M11.5 4H16v4.5M16 4l-6.5 6.5M14 11.5V14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h2.5',
  branch: 'M6.5 4v12m0-4c0-3.5 2-5 5.5-5h2.5M12.5 4.5 15 7l-2.5 2.5',
  continue: 'M10 4v11.5M5.5 11l4.5 4.5 4.5-4.5',
  cite: 'M8.5 6.5C6 7.5 4.5 9.5 4.5 12.5M4.5 12.5a2 2 0 1 0 4 0 2 2 0 0 0-4 0Zm11-6C13 7.5 11.5 9.5 11.5 12.5M11.5 12.5a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z',
  quote: 'M5 5v10M8.5 7.5h7M8.5 10h7M8.5 12.5h4.5',
  palette: 'M10 3a7 7 0 0 0 0 14c.9 0 1.5-.65 1.5-1.45 0-.4-.15-.75-.35-1.05-.2-.3-.35-.65-.35-1.05 0-.8.65-1.45 1.45-1.45H14a3 3 0 0 0 3-3C17 5.9 13.85 3 10 3ZM6.6 10.1h.01M7.9 6.9h.01M11.1 6h.01M13.9 7.9h.01',
  tag: 'M4 4.5v4.6a1 1 0 0 0 .3.7l6.5 6.5a1 1 0 0 0 1.4 0l4.1-4.1a1 1 0 0 0 0-1.4L9.8 4.3a1 1 0 0 0-.7-.3H4.5a.5.5 0 0 0-.5.5ZM8 7.5a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z',
  workspaces: frame + 'M3 7.5h14',
  chevron: 'M6 8.5l4 4 4-4',
  disclosure: forward, forward, back: 'M11.5 5.5 7 10l4.5 4.5',
  check: 'M4.5 10.5 8 14l7.5-8',
  rectangle: frame, previewBelow: frame + 'M3 11.5h14',
  more: 'M5 10h.01M10 10h.01M15 10h.01',
  moreCircle: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM7 10h.01m3 0h.01m3 0h.01',
  stack: 'M10 3.5 17 7l-7 3.5L3 7ZM3 10.5l7 3.5 7-3.5M3 14l7 3.5 7-3.5',
  pin: 'M7.5 3.5h5m-4 0v4L6 10.5v1h8v-1l-2.5-3v-4M10 11.5V17',
  minus: 'M4.5 10h11', grip: 'M8 5h.01M12 5h.01M8 10h.01M12 10h.01M8 15h.01M12 15h.01',
  openBeside: frame + 'M10 4v12M13.5 8.25v3.5M11.75 10h3.5',
  // The pane under the card: frame, divider, a line of text below.
  eye: 'M2.75 10S5.5 4.75 10 4.75 17.25 10 17.25 10 14.5 15.25 10 15.25 2.75 10 2.75 10ZM12.25 10a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Z',
  bottomPane: frame + 'M3 11h14M6 13.5h6',
  previewPane: frame + 'M11.5 4v12M13.75 7.5h1.25M13.75 10h1.25M13.75 12.5h1.25',
  hideLibrary: left + 'M13.5 8l-2 2 2 2',
  showLibrary: left + 'M11.5 8l2 2-2 2',
  mark: 'M6.5 13.5l7.3-7.3a1.5 1.5 0 0 0-2.1-2.1L4.5 11.5 4 14Zm-2.5 3h12',
  bullet: 'M4.5 6h.01M4.5 10h.01M4.5 14h.01M8 6h8M8 10h8M8 14h8',
  numbered: 'M4 4.5h1v3.5M4 8h2M4 12.2a1 1 0 0 1 2 .3c0 .9-2 1.5-2 2.5h2M9 6h7M9 10h7M9 14h7',
  task: 'M4 5.5h3.5V9H4Zm0 6h3.5V15H4Zm6-4.25h6m-6 6h6',
  link: 'M8.6 11.4a3 3 0 0 0 4.25 0l2.3-2.3a3 3 0 0 0-4.25-4.25l-.9.9m-.6 4.65a3 3 0 0 0-4.25 0l-2.3 2.3a3 3 0 0 0 4.25 4.25l.9-.9',
  web: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-7-7c-3.7 4-3.7 10 0 14m0-14c3.7 4 3.7 10 0 14M3 10h14',
  trash: 'M4 6h12M8 6V4.5A1 1 0 0 1 9 3.5h2a1 1 0 0 1 1 1V6m2.5 0-.6 9.1a1.5 1.5 0 0 1-1.5 1.4H7.6a1.5 1.5 0 0 1-1.5-1.4L5.5 6M8.5 9v5m3-5v5',
  picture: 'M5.5 4h9A1.5 1.5 0 0 1 16 5.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 4 14.5v-9A1.5 1.5 0 0 1 5.5 4ZM4.3 14l3.6-3.8 2.6 2.7 1.7-1.8 3.6 3.6M12.8 6.9a.9.9 0 1 0 0 1.8.9.9 0 0 0 0-1.8',
  compose: 'M9 4H5.5A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16h9a1.5 1.5 0 0 0 1.5-1.5V11M14.3 3.4a1.5 1.5 0 0 1 2.2 2.2l-6.3 6.4-2.9.7.7-2.9Z',
  undo: 'M7 8h6a3.5 3.5 0 0 1 0 7h-3M7 8l2.75-2.75M7 8l2.75 2.75',
  redo: 'M13 8H7a3.5 3.5 0 0 0 0 7h3M13 8l-2.75-2.75M13 8l-2.75 2.75',
  indent: 'M4 5h12M9.5 10H16M4 15h12M4.5 7.75 7 10l-2.5 2.25',
  outdent: 'M4 5h12M9.5 10H16M4 15h12M7 7.75 4.5 10 7 12.25',
  hideKeyboard: 'M3.5 4h13a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM6 6.75h.01M8.67 6.75h.01M11.33 6.75h.01M14 6.75h.01M7 9.25h6M8 14.5l2 2 2-2',
  copy: 'M8 7h6.5A1.5 1.5 0 0 1 16 8.5V15a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 15V8.5A1.5 1.5 0 0 1 8 7ZM4 13V5a1.5 1.5 0 0 1 1.5-1.5H12',
};

const fill = name => ['starFill', 'folderFill', 'bolt'].includes(name) ? 'currentColor' : 'none';
const width = name => ['more', 'grip'].includes(name) ? '2.2' : '1.5';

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
