import React, { memo, useMemo, useState } from 'react';

const order = new Intl.Collator(undefined, { numeric: true });

function browserFolders(folders, hasWorkspaceCards) {
  const groups = new Map();
  const hasWorkspaceContent = folders.some(path => path.startsWith('Workspaces/') &&
    !/^Workspaces\/Exposition(?:\/|$)/i.test(path)) ||
    hasWorkspaceCards;
  for (const path of folders) {
    if (/^Workspaces\/Exposition(?:\/|$)/i.test(path) || (path === 'Workspaces' && !hasWorkspaceContent)) continue;
    const slash = path.lastIndexOf('/');
    const parent = slash < 0 ? '' : path.slice(0, slash);
    const entry = { path, name: path.slice(slash + 1) };
    if (!groups.has(parent)) groups.set(parent, []);
    groups.get(parent).push(entry);
  }
  for (const list of groups.values()) list.sort((a, b) => order.compare(a.name, b.name) || order.compare(a.path, b.path));
  return groups;
}

export default memo(function FolderBrowser({ folders, cards, selected, choose, busy, hidden }) {
  const hasWorkspaceCards = folders.includes('Workspaces') &&
    cards.some(card => !card.manuscript && card.id.startsWith('Workspaces/'));
  const groups = useMemo(() => browserFolders(folders, hasWorkspaceCards), [folders, hasWorkspaceCards]);
  const [expanded, setExpanded] = useState(() => new Set());
  if (!groups.has('')) return null;

  function rows(parent) {
    const entries = groups.get(parent);
    if (!entries) return null;
    return <ul>{entries.map(({ name, path }) => {
      const children = groups.has(path);
      const open = expanded.has(path);
      return <li key={path}>
        <div className="folder-row">
          {children ? <button type="button" className="folder-disclosure" disabled={busy} aria-expanded={open}
            aria-label={`${open ? 'Collapse' : 'Expand'} ${path}`} onClick={() => {
              setExpanded(previous => {
                const next = new Set(previous);
                if (next.has(path)) next.delete(path);
                else next.add(path);
                return next;
              });
            }}>{open ? '⌄' : '›'}</button> : <span className="folder-disclosure" aria-hidden="true" />}
          <button type="button" className="folder-name" title={path} disabled={busy}
            aria-current={selected === path ? 'true' : undefined} onClick={() => choose(path)}>
            <span className="folder-icon" aria-hidden="true" />
            <span>{name}</span>
          </button>
        </div>
        {open && rows(path)}
      </li>;
    })}</ul>;
  }

  return <nav className="folder-browser" aria-label="Folders" hidden={hidden}>
    <h3>Folders</h3>
    {rows('')}
  </nav>;
});
