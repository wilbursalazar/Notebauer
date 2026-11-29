import React, { useLayoutEffect, useRef, useState } from 'react';

export default function EditorTabs({ tabs, active, busy, manuscript, label, newLabel, panel = 'live-editor', onSelect, onClose, onNew, onMenu }) {
  const row = useRef(null);
  const list = useRef(null);
  const selected = useRef(null);
  const [available, setAvailable] = useState(0);
  const [frozenWidth, setFrozenWidth] = useState(null);
  const even = Math.max(44, Math.min(200, available / Math.max(1, tabs.length)));
  const protectActive = frozenWidth === null && tabs.length > 1 && even < 110;
  const inactive = frozenWidth ?? (protectActive ? Math.max(44, Math.min(200, (available - 110) / (tabs.length - 1))) : even);
  const overflow = protectActive ? 110 + inactive * (tabs.length - 1) > available + 0.5
    : inactive * tabs.length > available + 0.5;

  useLayoutEffect(() => {
    const element = row.current;
    const measure = () => setAvailable(Math.max(0, element.clientWidth - 36));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const entry = selected.current;
    const viewport = list.current;
    if (!entry || !viewport) return;
    const target = entry.getBoundingClientRect();
    const bounds = viewport.getBoundingClientRect();
    if (target.right > bounds.right) viewport.scrollLeft += target.right - bounds.right;
    else if (target.left < bounds.left) viewport.scrollLeft -= bounds.left - target.left;
  }, [active, tabs.length, available, frozenWidth]);

  const addLabel = newLabel ?? (manuscript ? 'New manuscript tab' : 'New card tab');
  const add = <button type="button" className="editor-tab-new" disabled={busy}
    aria-label={addLabel} title={addLabel} onClick={onNew}>+</button>;

  return <div className="editor-tab-bar" ref={row} onPointerLeave={() => setFrozenWidth(null)}>
    <div ref={list} className="editor-tab-scroll">
      <div className="editor-tab-list" role="tablist" aria-label={label ?? (manuscript ? 'Manuscript tabs' : 'Card tabs')}>
        {tabs.map((tab, index) => {
          const current = tab.id === active;
          const width = current && protectActive ? 110 : inactive;
          return <div className="editor-tab" data-current={current || undefined} data-crowded={width < 96 || undefined} key={tab.id ?? 'draft'}
            ref={current ? selected : null} style={{ width }}>
            <button type="button" className="editor-tab-title" role="tab" aria-selected={current}
              aria-controls={panel} title={tab.id ?? 'Unsaved draft'} disabled={busy}
              tabIndex={current ? 0 : -1} onClick={() => onSelect(tab)}
              onContextMenu={onMenu ? event => onMenu(tab, event) : undefined}
              onKeyDown={event => {
                if (onMenu && (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) {
                  onMenu(tab, event);
                  return;
                }
                let target;
                if (event.key === 'ArrowLeft') target = (index + tabs.length - 1) % tabs.length;
                else if (event.key === 'ArrowRight') target = (index + 1) % tabs.length;
                else if (event.key === 'Home') target = 0;
                else if (event.key === 'End') target = tabs.length - 1;
                else return;
                event.preventDefault();
                if (target !== index) void Promise.resolve(onSelect(tabs[target])).then(opened => {
                  if (!opened) return;
                  requestAnimationFrame(() => {
                    const focus = document.activeElement;
                    if (focus === document.body || list.current?.contains(focus)) {
                      selected.current?.querySelector('[role="tab"]')?.focus();
                    }
                  });
                });
              }}>{tab.title}</button>
            {(tab.id || tabs.length > 1) && <button type="button" className="editor-tab-close" disabled={busy}
              aria-label={`Close ${tab.title}`} title="Close Tab" onClick={event => {
                if (event.detail > 0 && index < tabs.length - 1) setFrozenWidth(width);
                void Promise.resolve(onClose(tab)).then(closed => { if (closed === false) setFrozenWidth(null); });
              }}>×</button>}
          </div>;
        })}
      </div>
      {!overflow && add}
    </div>
    {overflow && add}
  </div>;
}
