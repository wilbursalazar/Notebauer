// Find and replace in the open card or chapter: one line at its top, with the keyboard staying in the field.
import React, { useEffect, useRef, useState } from 'react';

/** `find`: { replace } — ⌘F opens the first line only; ⌥⇧⌘F and the ⋯ menu also show Replace. */
export function FindBar({ editor, find, close }) {
  const [query, setQuery] = useState(() => {
    const chosen = editor.current?.selectedText() ?? '';
    return chosen.includes('\n') ? '' : chosen;
  });
  const [replacement, setReplacement] = useState('');
  const [found, setFound] = useState(null);
  const field = useRef(null);
  const go = (step, value = query, change = null) => setFound(value ? editor.current?.find(value, step, change) ?? null : (editor.current?.endFind(), null));
  useEffect(() => { field.current?.focus(); field.current?.select(); }, [find]);
  useEffect(() => {
    if (query) go(0);
    // The card may have been loaded anew meanwhile; its marks go with the bar.
    return () => editor.current?.endFind();
  }, []);
  const done = () => { close(); editor.current?.endFind(); editor.current?.focus(); };
  const keep = event => event.preventDefault(); // the field keeps the keyboard
  const count = !query ? '' : found?.count ? `${found.index + 1} of ${found.count}` : 'None';
  return <form className="m-find" role="search" aria-label="Find in document" onSubmit={event => { event.preventDefault(); go(1); }}
    onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); done(); }
      else if (event.key === 'Enter' && event.shiftKey) { event.preventDefault(); go(-1); }
      else if (event.metaKey && event.key.toLowerCase() === 'g') { event.preventDefault(); go(event.shiftKey ? -1 : 1); }
    }}>
    <div className="m-find-line">
      <label className="m-find-field"><input ref={field} type="text" enterKeyHint="search" autoCapitalize="off" autoCorrect="off" spellCheck={false} aria-label="Find in document"
        placeholder="Find" value={query} onChange={event => { setQuery(event.target.value); go(0, event.target.value); }} />
        <span className="m-find-count" role="status">{count}</span></label>
      <button type="button" className="m-icon m-find-step" aria-label="Previous match" disabled={!found?.count} onPointerDown={keep} onMouseDown={keep} onClick={() => go(-1)}>‹</button>
      <button type="button" className="m-icon m-find-step" aria-label="Next match" disabled={!found?.count} onPointerDown={keep} onMouseDown={keep} onClick={() => go(1)}>›</button>
      <button type="button" className="m-find-done" onClick={done}>Done</button>
    </div>
    {find.replace && <div className="m-find-line">
      <label className="m-find-field"><input type="text" autoCapitalize="off" aria-label="Replace with" placeholder="Replace with" value={replacement}
        onChange={event => setReplacement(event.target.value)} /></label>
      <button type="button" className="m-find-done" disabled={!found?.count} onPointerDown={keep} onMouseDown={keep} onClick={() => go(1, query, replacement)}>Replace</button>
    </div>}
  </form>;
}
