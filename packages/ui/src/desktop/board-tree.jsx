import React, { useMemo, useState } from 'react';
import { branches } from './board-layout.js';
import { Glyph } from './icons.jsx';

export default function BoardTree({ cards, disabled, open }) {
  const { children, themes } = useMemo(() => branches(cards), [cards]);
  const [collapsed, setCollapsed] = useState(() => new Set());
  const [selectedTheme, setSelectedTheme] = useState('');
  const theme = themes.includes(selectedTheme) ? selectedTheme : '';

  function rows(parent, depth = 0) {
    return (children.get(parent) ?? []).flatMap(card => {
      const hasChildren = children.has(card.id);
      const expanded = Boolean(theme) || !collapsed.has(card.id);
      const below = expanded ? rows(card.id, depth + 1) : [];
      if (theme && card.theme !== theme && !below.length) return [];
      const tag = card.theme && <span className="board-tree-theme">
        <i aria-hidden="true" style={{ backgroundColor: `hsl(${themes.indexOf(card.theme) % 13 * 360 / 13} 55% 54%)` }} />
        #{card.theme}
      </span>;
      return [
        <li key={card.id} className="board-tree-row" style={{ paddingInlineStart: depth * 17 }}>
          {hasChildren ? <button className="board-tree-disclosure" aria-expanded={expanded}
            aria-label={`${expanded ? 'Collapse' : 'Expand'} ${card.title}`} disabled={disabled || Boolean(theme)}
            onClick={() => setCollapsed(previous => {
              const next = new Set(previous);
              if (next.has(card.id)) next.delete(card.id);
              else next.add(card.id);
              return next;
            })}><Glyph name={expanded ? 'chevron' : 'disclosure'} size={11} /></button> : <span className="board-tree-disclosure" />}
          <button className="board-tree-card" disabled={disabled} onClick={() => open(card)}>
            <span className="board-tree-number">{card.number}</span>
            <span>{card.title}</span>{tag}
          </button>
        </li>,
        ...below,
      ];
    });
  }

  return <div className="board-panel board-tree">
    {/* Swift's CardTreeView: the title and a compact Theme picker on one row, the hint, then the list on its own sheet. */}
    <div className="board-header"><h3>Board branches</h3>
      <label className="board-tree-theme-picker"><span>Theme</span>
        <select aria-label="Theme" value={theme} disabled={disabled} onChange={event => setSelectedTheme(event.target.value)}>
          <option value="">All themes</option>
          {themes.map(tag => <option key={tag} value={tag}>#{tag}</option>)}
        </select></label>
    </div>
    {!children.size && <p className="board-tree-hint">Add numbered Zettels to see their branches here.</p>}
    <div className="board-tree-sheet">{children.size ? <ul className="board-tree-list">{rows('')}</ul> : null}</div>
  </div>;
}
