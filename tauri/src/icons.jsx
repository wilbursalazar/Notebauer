import React from 'react';

const folder = 'M3 7a2 2 0 0 1 2-2h4l2.4 2.5H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z';
const document = 'M6 3.5h8l4 4V19a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 19zm8 0v4h4M9 12h6m-6 4h6';
const printer = 'M7 8V3.5h10V8M7 17H5a2 2 0 0 1-2-2v-4.5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2V15a2 2 0 0 1-2 2h-2m-10-3h10v6.5H7zm10-3h1';
const panel = <rect x="3" y="4.5" width="18" height="15" rx="2.5" />;
const book = <path d="M5 4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v16H7a2 2 0 0 1-2-2zm0 14a2 2 0 0 1 2-2h12" />;
const grid = <path d="M4 4h6v6H4zm10 0h6v6h-6zM4 14h6v6H4zm10 0h6v6h-6z" />;
const star = 'm12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.4l6.1-.9z';
const pin = 'M9 4h6l-1 6 3 3v2H7v-2l3-3z';
const paths = {
  cards: <><rect x="4" y="7" width="16" height="13" rx="2.5" /><path d="M7 4h10M8 11h8m-8 4h5" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  star: <path d={star} />,
  starFill: <path d={star} fill="currentColor" />,
  printer: <path d={printer} />,
  printerFill: <path d={printer} />,
  media: <><rect x="4" y="3.5" width="16" height="17" rx="2" /><path d="m7 16 3.2-3.5 2.4 2.4 1.9-1.8 2.5 2.9" /><circle cx="9" cy="8.5" r="1.25" /></>,
  search: <><circle cx="10.5" cy="10.5" r="6.3" /><path d="m15.3 15.3 4.4 4.4" /></>,
  boards: grid,
  index: <>{book}<path d="m9 12 2.1-5 2.1 5m-3.5-1.5h2.8m6.5-3H21m-2 4H21" /></>,
  bibliography: <>{book}<path d="M9 7h6m-6 4h5" /></>,
  refresh: <path d="M19.4 9A7.8 7.8 0 1 0 20 14M20 4.5V9h-4.5" />,
  settings: <><circle cx="12" cy="12" r="2.6" /><path d="m10 3-.7 2.3-1.8.8-2.1-1.1L3.2 7.2l1.1 2.1-.8 1.8-2.3.7v2.4l2.3.7.8 1.8-1.1 2.1 2.2 2.2 2.1-1.1 1.8.8.7 2.3h4l.7-2.3 1.8-.8 2.1 1.1 2.2-2.2-1.1-2.1.8-1.8 2.3-.7v-2.4l-2.3-.7-.8-1.8 1.1-2.1L18.6 5l-2.1 1.1-1.8-.8L14 3z" transform="translate(1.2 .3) scale(.9)" /></>,
  split: <>{panel}<path d="M12 5v14" /></>,
  inspector: <>{panel}<path d="M15.5 5v14m2-10.5h1.5m-1.5 3h1.5" /></>,
  outline: <path d="M4.5 6h2m3 0h10m-13 6h2m3 0h8m-11 6h2m3 0h6" />,
  pin: <><path d={pin} /><path d="M12 15v6" /></>,
  pinFill: <><path d={pin} fill="currentColor" /><path d="M12 15v6" /></>,
  focus: <><path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4" /><circle cx="12" cy="12" r="2.5" /></>,
  fullscreen: <path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  close: <path d="m6.5 6.5 11 11m0-11-11 11" />,
  sort: <path d="M7.5 19V5m-3 3 3-3 3 3m6 11V5m-3 11 3 3 3-3" />,
  folder: <path d={folder} />,
  folderFill: <><path d={folder} fill="currentColor" stroke="none" /><path d="M3.7 9h16.6" stroke="var(--sidebar)" opacity=".65" /></>,
  research: <path d="M4 4h4v16H4zm7 0h4v16h-4zm5 .8 3.1-.8 3 15.1-3.2.7zM4 16h4m3 0h4" />,
  zettel: <path d="M9.5 4 7.5 20m9-16-2 16M5 9h15M4 15h15" />,
  quick: <path d="m13 3-7 10h5l-1 8 8-11h-5z" />,
  exposition: <path d={document} />,
  draft: <path d="M11 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-5m-2-9 3 3-8.5 8.5-4 1 1-4z" />,
  promote: <path d="M6 18 18 6M10 6h8v8" />,
  branch: <><circle cx="6.5" cy="6" r="2.2" /><circle cx="6.5" cy="18" r="2.2" /><circle cx="17.5" cy="6" r="2.2" /><path d="M6.5 8.2v7.6m0-.6a9 9 0 0 1 8.8-9.2" /></>,
  continue: <path d="M12 4v12m-4-4 4 4 4-4m-10 8h12" />,
  quote: <path d="M10 11H5.5A5.5 5.5 0 0 1 11 5m-1 6v6H5v-6m14 0h-4.5A5.5 5.5 0 0 1 20 5m-1 6v6h-5v-6" />,
  tag: <><path d="M3.5 4h8.4l8.4 8.5a1.7 1.7 0 0 1 0 2.4l-5.4 5.4a1.7 1.7 0 0 1-2.4 0L4 11.9z" /><circle cx="8.4" cy="8.6" r="1.2" /></>,
  workspaces: grid,
  chevron: <path d="m6.5 9 5.5 5.5L17.5 9" />,
  disclosure: <path d="m9 6.5 5.5 5.5L9 17.5" />,
  check: <path d="m5.5 12 4.5 4.5 8.5-9" />,
  sidebarLeft: <>{panel}<path d="M9 5v14m-4-10h2m-2 3h2m-2 3h2" /></>,
  rectangle: panel,
  back: <path d="m14.5 5.5-6.5 6.5 6.5 6.5" />,
  forward: <path d="m9.5 5.5 6.5 6.5-6.5 6.5" />,
  previewRight: <>{panel}<path d="M12 5v14m3-10h3m-3 3h3" /></>,
  previewLeft: <>{panel}<path d="M12 5v14M6 9h3m-3 3h3" /></>,
  previewBelow: <>{panel}<path d="M3.5 12h17M7 16h6" /></>,
  more: <><circle cx="12" cy="12" r="8.5" /><path d="M8 12h.1m3.9 0h.1m3.9 0h.1" strokeWidth="2.4" /></>,
  stack: <><rect x="5" y="9" width="14" height="11" rx="2" /><path d="M6.5 6h11m-9-3h7" /></>,
  clear: <><circle cx="12" cy="12" r="8.5" /><path d="m9 9 6 6m0-6-6 6" /></>,
};

export function Glyph({ name, size = 18, className, title }) {
  const shape = paths[name];
  if (!shape) return null;
  return <svg className={className} viewBox="0 0 24 24" width={size} height={size} fill="none"
    stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"
    aria-hidden={title ? undefined : 'true'} role={title ? 'img' : undefined}>
    {title && <title>{title}</title>}
    {shape}
  </svg>;
}
