import React from 'react';

// Small line icons for the library, standing in for the SF Symbols the Swift app uses
// (folder, folder.fill, number, bolt, books.vertical, text.book.closed, doc.text, square.and.pencil,
// arrow.up.arrow.down, chevron, checkmark). They draw in currentColor.
const paths = {
  folder: <path d="M1.5 4.5a1 1 0 0 1 1-1h3.2l1.3 1.4h6.5a1 1 0 0 1 1 1v6.6a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z" />,
  folderFill: <path fill="currentColor" d="M1.5 4.5a1 1 0 0 1 1-1h3.2l1.3 1.4h6.5a1 1 0 0 1 1 1v6.6a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z" />,
  zettel: <path d="M6 2.5 4.8 13.5M11.2 2.5 10 13.5M2.8 6h11M2.2 10h11" />,
  quick: <path fill="currentColor" stroke="none" d="M9.2 1.5 3.4 9.1h4l-1 5.4 5.9-7.7h-4z" />,
  research: <path d="M2.5 2.5h2.6v11H2.5zM6.6 2.5h2.6v11H6.6zM10.4 3.2l2.4-.7 2.2 10.6-2.4.6z" />,
  bibliography: <path d="M3 2.5h8.5a1 1 0 0 1 1 1v10H4a1 1 0 0 1-1-1zM3 11.5h9.5M5.5 5.5h4.5M5.5 7.8h3" />,
  manuscript: <path d="M4 1.8h5.5L12.5 5v9.2H4zM9.3 1.8V5h3.2M6 8h4.5M6 10.5h4.5" />,
  draft: <path d="M12.5 8.6v4.4a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h4.4M11.6 2.1l2.3 2.3-5.6 5.6-2.9.6.6-2.9z" />,
  sort: <path d="M5 13V3M2.6 5.4 5 3l2.4 2.4M11 3v10M8.6 10.6 11 13l2.4-2.4" />,
  chevron: <path d="m6 3.5 4.5 4.5L6 12.5" />,
  check: <path d="m3 8.5 3 3 7-7" />,
  cards: <path d="M2.5 5.5h9v8h-9zM4.5 3.5h9v8" />,
  stack: <path d="M3.5 6.5h9v7h-9zM4.8 4.5h6.4M6 2.5h4" />,
  clock: <><circle cx="8" cy="8" r="6" /><path d="M8 4.6V8l2.4 1.6" /></>,
  star: <path d="m8 1.9 1.85 3.9 4.25.55-3.1 2.95.8 4.2L8 11.45 4.2 13.5l.8-4.2-3.1-2.95 4.25-.55z" />,
  starFill: <path fill="currentColor" d="m8 1.9 1.85 3.9 4.25.55-3.1 2.95.8 4.2L8 11.45 4.2 13.5l.8-4.2-3.1-2.95 4.25-.55z" />,
  printer: <path d="M4.5 6V2.5h7V6M4.5 11.5H3a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v3.5a1 1 0 0 1-1 1h-1.5M4.5 9.5h7v4h-7z" />,
  clear: <><circle cx="8" cy="8" r="6.2" fill="currentColor" stroke="none" opacity=".55" /><path d="m5.8 5.8 4.4 4.4m0-4.4-4.4 4.4" stroke="var(--sidebar, #fff)" strokeWidth="1.6" /></>,
};

export function Icon({ name, className = '', title }) {
  const shape = paths[name];
  if (!shape) return null;
  return <svg className={`library-icon ${className}`} viewBox="0 0 16 16" width="16" height="16" fill="none"
    stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round"
    aria-hidden={title ? undefined : 'true'} role={title ? 'img' : undefined}>
    {title && <title>{title}</title>}
    {shape}
  </svg>;
}
