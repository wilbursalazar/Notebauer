import React, { useLayoutEffect, useRef, useState } from 'react';
import { ChromeIcon } from './app-layout.jsx';
import { displayCardTitle } from './app-layout.js';
import { manuscriptName } from './card-library.js';

export const DETACHED_TAB_TYPE = 'application/x-notebauer-editor-tab';

// Narrower than this a title can't be read; more tabs than fit scroll instead.
const READABLE = 120;
const CURRENT = 140;

export default function EditorTabs({ tabs, active, busy, manuscript, quiet = manuscript, label, newLabel, panel = 'live-editor', focused = true,
  onSelect, onClose, onNew, onMenu, onBeside, onInspector, inspectorVisible, onTearOff, onReturnTab, onManuscriptDrag }) {
  const row = useRef(null);
  const list = useRef(null);
  const selected = useRef(null);
  const gesture = useRef(null);
  const suppressClick = useRef(false);
  const [available, setAvailable] = useState(0);
  const [frozenWidth, setFrozenWidth] = useState(null);
  const [pull, setPull] = useState(null);
  const [dropTarget, setDropTarget] = useState(false);
  const mac = /Mac/i.test(navigator.platform);
  const activeIndex = tabs.findIndex(tab => tab.id === active);
  const even = Math.max(READABLE, Math.min(200, available / Math.max(1, tabs.length)));
  const protectActive = frozenWidth === null && tabs.length > 1 && even < CURRENT;
  const inactive = frozenWidth ?? (protectActive ? Math.max(READABLE, Math.min(200, (available - CURRENT) / (tabs.length - 1))) : even);
  const overflow = quiet || (protectActive ? CURRENT + inactive * (tabs.length - 1) > available + 0.5
    : inactive * tabs.length > available + 0.5);

  useLayoutEffect(() => {
    const element = row.current;
    const pinned = (onBeside ? 25 : 0) + (onInspector ? 25 : 0);
    const measure = () => setAvailable(Math.max(0, element.clientWidth - 36 - pinned));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [Boolean(onBeside), Boolean(onInspector)]);

  useLayoutEffect(() => {
    const entry = selected.current;
    const viewport = list.current;
    if (!entry || !viewport) return;
    const target = entry.getBoundingClientRect();
    const bounds = viewport.getBoundingClientRect();
    if (target.right > bounds.right) viewport.scrollLeft += target.right - bounds.right;
    else if (target.left < bounds.left) viewport.scrollLeft -= bounds.left - target.left;
  }, [active, tabs.length, available, frozenWidth]);

  function finishPull(event, tab) {
    if (event.type === 'pointerup') event.currentTarget.draggable = false;
    const origin = gesture.current;
    if (!origin || origin.pointer !== event.pointerId) return;
    gesture.current = null;
    setPull(null);
    if (event.type !== 'pointerup' || Math.abs(event.clientY - origin.y) <= 34) return;
    suppressClick.current = true;
    onTearOff?.(tab, [event.screenX, event.screenY]);
  }

  const addLabel = newLabel ?? (manuscript ? 'New Exposition' : 'New Card');
  const add = <button type="button" className="editor-tab-new" disabled={busy}
    aria-label={addLabel} title={addLabel} onClick={onNew}><ChromeIcon name="plus" size={15} /></button>;

  return <div className="editor-tab-bar" ref={row} onPointerLeave={() => setFrozenWidth(null)} data-quiet={quiet || undefined} data-drop-target={dropTarget || undefined}
    onDragOver={event => {
      if (!onReturnTab || busy || !event.dataTransfer.types.includes(DETACHED_TAB_TYPE)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      setDropTarget(true);
    }} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setDropTarget(false); }}
    onDrop={event => {
      setDropTarget(false);
      if (!onReturnTab || busy || !event.dataTransfer.types.includes(DETACHED_TAB_TYPE)) return;
      event.preventDefault();
      onReturnTab(event.dataTransfer.getData(DETACHED_TAB_TYPE));
    }}>
    <div ref={list} className="editor-tab-scroll">
      <div className="editor-tab-list" role="tablist" aria-label={label ?? (manuscript ? 'Exposition tabs' : 'Card tabs')}>
        {tabs.map((tab, index) => {
          const current = index === activeIndex;
          const width = current && protectActive ? CURRENT : inactive;
          const dragged = pull?.id === tab.id ? pull : null;
          const tearable = onTearOff && tab.id && !tab.external;
          const movable = onManuscriptDrag && tab.manuscript && tab.id && !tab.external;
          const title = tab.manuscript && tab.id ? manuscriptName(tab.id) : displayCardTitle(tab.title);
          return <div className="editor-tab" data-current={current || undefined} data-crowded={width < CURRENT || undefined} key={tab.id ?? 'draft'}
            data-focused={current && focused || undefined} data-pulling={Boolean(dragged) || undefined}
            ref={current ? selected : null} style={{ width: quiet ? undefined : width, transform: dragged ? `translate(${dragged.x}px, ${dragged.y}px)` : undefined }}>
            <button type="button" className="editor-tab-title" role="tab" aria-selected={current}
              aria-controls={panel}
              title={movable ? `${tab.id}\n${mac ? 'Option' : 'Shift'}-drag to place in a Manuscripts folder`
                : tab.id ?? 'Unsaved draft'} disabled={busy}
              tabIndex={index === Math.max(0, activeIndex) ? 0 : -1} onClick={event => {
                if (suppressClick.current && event.detail > 0) { suppressClick.current = false; return; }
                onSelect(tab);
              }}
              onPointerDown={event => {
                suppressClick.current = false;
                event.currentTarget.draggable = false;
                if (movable && !busy && (mac ? event.altKey : event.shiftKey) && event.button === 0 &&
                    event.pointerType !== 'touch') {
                  event.currentTarget.draggable = true;
                  return;
                }
                if (!tearable || busy || event.button !== 0 || event.ctrlKey || event.pointerType === 'touch') return;
                event.currentTarget.setPointerCapture(event.pointerId);
                gesture.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
              }}
              onPointerMove={event => {
                const origin = gesture.current;
                if (origin?.pointer !== event.pointerId) return;
                const y = event.clientY - origin.y;
                const x = (event.clientX - origin.x) * .3;
                if (Math.abs(y) > 8) setPull({ id: tab.id, x, y });
                else setPull(null);
              }}
              onPointerUp={event => finishPull(event, tab)} onPointerCancel={event => finishPull(event, tab)}
              onLostPointerCapture={event => finishPull(event, tab)}
              onDragStart={movable ? event => onManuscriptDrag(event.dataTransfer, tab) : undefined}
              onDragEnd={movable ? event => { event.currentTarget.draggable = false; } : undefined}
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
              }}><span>{title}</span></button>
            {(tab.id || tabs.length > 1) && <button type="button" className="editor-tab-close" disabled={busy} tabIndex={current ? 0 : -1}
              aria-label={`Close ${title}`} title="Close Tab" onClick={event => {
                if (event.detail > 0 && index < tabs.length - 1) setFrozenWidth(width);
                void Promise.resolve(onClose(tab)).then(closed => { if (closed === false) setFrozenWidth(null); });
              }}><ChromeIcon name="close" size={13} /></button>}
          </div>;
        })}
      </div>
      {!overflow && add}
    </div>
    {(onBeside || onInspector || overflow) && <div className="editor-tab-actions">
      {onBeside && <button type="button" disabled={busy} aria-label="Open Beside" title="Open Beside" onClick={onBeside}><ChromeIcon name="openBeside" size={16} /></button>}
      {onInspector && <button type="button" className="editor-preview-toggle" disabled={busy} aria-label="Bottom Pane" aria-pressed={Boolean(inspectorVisible)}
        title={inspectorVisible ? 'Hide Preview and Backlinks' : 'Show Preview and Backlinks'} onClick={onInspector}><ChromeIcon name="bottomPane" size={16} /></button>}
      {overflow && add}
    </div>}
  </div>;
}
