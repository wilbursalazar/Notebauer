import React, { useLayoutEffect, useRef, useState } from 'react';
import { Glyph } from './icons.jsx';

function commandIcon(id) {
  const action = id.split(':')[1] ?? '';
  if (action === 'search') return 'search';
  if (action === 'sync') return 'refresh';
  if (action.startsWith('import')) return 'importCard';
  if (action.startsWith('export')) return 'exportCard';
  return 'bolt';
}

export function AddonPalette({ commands, close, run }) {
  const dialog = useRef(null);
  const selected = useRef(null);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const terms = query.trim().toLowerCase().split(/\s+/);
  const direct = [], related = [];
  for (const command of commands) {
    const title = command.name.toLowerCase();
    const source = (command.addonName + ' ' + command.addon).toLowerCase();
    if (terms.every(term => title.includes(term))) direct.push(command);
    else if (terms.every(term => title.includes(term) || source.includes(term))) related.push(command);
  }
  const results = direct.concat(related);
  const active = Math.min(index, results.length - 1);

  useLayoutEffect(() => { dialog.current.showModal(); }, []);
  useLayoutEffect(() => { selected.current?.scrollIntoView({ block: 'nearest' }); }, [active, query]);

  function choose(command) {
    if (!command || !dialog.current.open) return;
    dialog.current.close();
    run(command.id);
  }

  function navigate(event) {
    if (event.nativeEvent.isComposing || !results.length) return;
    if (event.key === 'Enter') choose(results[active]);
    else if (event.key === 'ArrowDown') setIndex((active + 1) % results.length);
    else if (event.key === 'ArrowUp') setIndex((active + results.length - 1) % results.length);
    else return;
    event.preventDefault();
  }

  return <dialog ref={dialog} className="addon-commands" aria-label="Add-on Commands" onClose={close}
    onPointerDown={event => {
      if (event.target !== dialog.current) return;
      const rect = dialog.current.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.current.close();
    }}>
    <div className="addon-command-search">
      <Glyph name="search" size={24} />
      <input autoFocus role="combobox" aria-label="Search add-on commands" aria-autocomplete="list"
        aria-controls="addon-results" aria-expanded="true" aria-activedescendant={active >= 0 ? 'addon-result-' + active : undefined}
        placeholder="Search add-on commands" autoComplete="off" spellCheck={false} value={query}
        onChange={event => { setQuery(event.target.value); setIndex(0); }} onKeyDown={navigate} />
      <button type="button" aria-label="Close command palette" onClick={() => dialog.current.close()}><kbd>esc</kbd></button>
    </div>
    <div className="addon-command-list" id="addon-results" role="listbox" aria-label="Commands">
      {results.map((command, i) => <button type="button" role="option" id={'addon-result-' + i} key={command.id}
        ref={active === i ? selected : null} aria-selected={active === i} tabIndex={-1}
        onPointerMove={() => setIndex(i)} onMouseDown={event => event.preventDefault()} onClick={() => choose(command)}>
        <Glyph name={commandIcon(command.id)} size={18} />
        <span>{command.name}</span>
        <small>{command.addonName}</small>
      </button>)}
    </div>
    {!results.length && <p role="status">{commands.length ? 'No matching commands' : 'Enable add-ons in Settings → Add-ons to see their commands.'}</p>}
    <footer>
      <span aria-live="polite">{results.length} {results.length === 1 ? 'command' : 'commands'}</span>
      <kbd>↑</kbd><kbd>↓</kbd> Navigate <kbd>↵</kbd> Run
    </footer>
  </dialog>;
}
