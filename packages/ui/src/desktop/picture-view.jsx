// A picture opened from its link: beside the card, where PDFs open. A click switches between fitting and its real size.
import React, { useEffect, useState } from 'react';
import { REVEAL_LABEL } from './card-library.jsx';
import { Glyph } from './icons.jsx';
import { imageUrl } from './math-image.js';

export const isPicturePath = path => /\.(png|jpe?g|gif|webp|svg)$/i.test(path ?? '');

export default function PictureView({ id, expanded, toggle, close, reveal }) {
  const [url, setUrl] = useState(undefined), [actual, setActual] = useState(false);
  useEffect(() => { let live = true; void imageUrl('', id).then(found => { if (live) setUrl(found); }); return () => { live = false; }; }, [id]);
  const name = id.split('/').at(-1);
  return <aside className={`reader picture-view${expanded ? ' reader-expanded' : ''}`} aria-label="Picture"
    onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); close(); } }}>
    <header className="reader-toolbar">
      <h2 title={id}>{name}</h2>
      <button className="reader-icon" aria-label={REVEAL_LABEL} title={REVEAL_LABEL} onClick={reveal}><Glyph name="folder" size={14} /></button>
      <button className="reader-icon" aria-label={expanded ? 'Show Beside Card' : 'Expand'} title={expanded ? 'Show Beside Card' : 'Expand'} onClick={toggle}><Glyph name="fullscreen" size={14} /></button>
      <button className="reader-icon" aria-label="Close" title="Close" onClick={close}><Glyph name="close" size={14} /></button>
    </header>
    <div className="picture-stage" data-actual={actual || undefined} tabIndex={0}>
      {url ? <img src={url} alt={name} title={actual ? 'Click to fit' : 'Click for full size'} onClick={() => setActual(value => !value)} />
        : url === null && <p>This picture isn’t in the vault: {id}</p>}
    </div>
  </aside>;
}
