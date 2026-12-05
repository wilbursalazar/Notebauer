import React, { useLayoutEffect, useRef, useState } from 'react';
import { Glyph } from './icons.jsx';
import './touch-workspace.css';

const compactQuery = '(max-width: 900px), (max-height: 520px)';

export function useTouchWorkspace() {
  const touch = navigator.maxTouchPoints > 0;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (touch && navigator.platform === 'MacIntel');
  const [compact, setCompact] = useState(() => touch && matchMedia(compactQuery).matches);

  useLayoutEffect(() => {
    if (!touch) return;
    const root = document.documentElement;
    const media = matchMedia(compactQuery);
    const viewport = window.visualViewport;
    let frame;
    const measure = () => {
      if (!viewport || viewport.scale !== 1) return;
      const hasKeyboard = root.clientHeight - viewport.height > 100;
      root.toggleAttribute('data-touch-keyboard', hasKeyboard);
      if (hasKeyboard) root.style.setProperty('--touch-viewport-height', `${viewport.height}px`);
      else root.style.removeProperty('--touch-viewport-height');
      root.style.setProperty('--touch-viewport-top', `${viewport.offsetTop}px`);
    };
    const geometryChanged = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const sizeChanged = () => { setCompact(media.matches); geometryChanged(); };
    root.setAttribute('data-touch-workspace', '');
    media.addEventListener('change', sizeChanged);
    viewport?.addEventListener('resize', geometryChanged);
    viewport?.addEventListener('scroll', geometryChanged);
    measure();
    return () => {
      cancelAnimationFrame(frame);
      media.removeEventListener('change', sizeChanged);
      viewport?.removeEventListener('resize', geometryChanged);
      viewport?.removeEventListener('scroll', geometryChanged);
      root.removeAttribute('data-touch-workspace');
      root.removeAttribute('data-touch-keyboard');
      root.style.removeProperty('--touch-viewport-height');
      root.style.removeProperty('--touch-viewport-top');
    };
  }, [touch]);

  return { touch, compact, ios };
}

export function useWorkspaceSwipe(workspace, enabled, navigate, axis = 'horizontal') {
  const route = useRef(navigate);
  useLayoutEffect(() => { route.current = navigate; }, [navigate]);
  useLayoutEffect(() => {
    const node = workspace.current;
    if (!enabled || !node) return;
    const vertical = axis === 'vertical';
    let start;
    const cancel = () => { start = null; };
    function begin(event) {
      cancel();
      const finger = event.touches[0];
      if (event.touches.length !== 1 || (vertical && !event.target.closest?.('[data-swipe-handle]')) ||
          event.target.closest?.('input, textarea, select, a, [role="menu"], .reader, .preview-stage, .touch-formatting, .cm-tooltip, .workspace-splitter, .editor-tab-bar')) return;
      const editor = event.target.closest?.('.cm-editor');
      const selection = window.getSelection();
      if (editor && selection && !selection.isCollapsed && editor.contains(selection.anchorNode)) return;
      start = { id: finger.identifier, x: finger.clientX, y: finger.clientY, time: event.timeStamp, editor };
    }
    function movement(finger, origin) {
      const x = finger.clientX - origin.x;
      const y = finger.clientY - origin.y;
      return vertical ? [y, x] : [x, y];
    }
    function track(event) {
      if (!start) return;
      const finger = event.touches[0];
      if (event.touches.length !== 1 || finger.identifier !== start.id || event.timeStamp - start.time > 650) return cancel();
      const [along, across] = movement(finger, start);
      if (Math.abs(across) > 24 && Math.abs(across) > Math.abs(along)) return cancel();
      if (Math.abs(along) >= 18 && Math.abs(along) >= Math.abs(across) * 1.6 && event.cancelable) {
        const selection = window.getSelection();
        if (start.editor && selection && !selection.isCollapsed && start.editor.contains(selection.anchorNode)) return cancel();
        event.preventDefault();
      }
    }
    function finish(event) {
      if (!start) return;
      const origin = start;
      cancel();
      if (event.touches.length || event.timeStamp - origin.time > 650) return;
      const finger = Array.from(event.changedTouches).find(touch => touch.identifier === origin.id);
      if (!finger) return;
      const [along, across] = movement(finger, origin);
      if (Math.abs(along) < 54 || Math.abs(along) < Math.abs(across) * 1.6) return;
      const direction = vertical ? (along > 0 ? 'down' : 'up') : (along > 0 ? 'right' : 'left');
      if (route.current(direction) && event.cancelable) event.preventDefault();
    }
    node.addEventListener('touchstart', begin, { capture: true, passive: true });
    node.addEventListener('touchmove', track, { capture: true, passive: false });
    node.addEventListener('touchend', finish, { capture: true, passive: false });
    node.addEventListener('touchcancel', cancel, true);
    return () => {
      node.removeEventListener('touchstart', begin, true);
      node.removeEventListener('touchmove', track, true);
      node.removeEventListener('touchend', finish, true);
      node.removeEventListener('touchcancel', cancel, true);
    };
  }, [workspace, enabled, axis]);
}

export function TouchWorkspaceNavigation({ pane, select, manuscript, companion, reference, hasVault, onNew }) {
  if (!hasVault) return null;
  const tabs = [
    ['library', 'Library', 'cards'],
    ['new', 'New Card', 'plus'],
    ...(manuscript ? [['outline', 'Outline', 'outline']] : []),
    ...(companion ? [['companion', companion, companion === 'Research' ? 'stack' : 'media']] : []),
    ...(reference ? [['reference', 'Card', 'openBeside']] : []),
  ];
  return <nav className="touch-workspace-navigation" aria-label="Workspace panes">
    {tabs.map(([id, name, icon]) => <button key={id} type="button" aria-current={pane === id ? 'page' : undefined}
      aria-label={id === 'new' ? name : undefined} disabled={id === 'new' && !onNew}
      onClick={id === 'new' ? onNew : () => select(id)}><Glyph name={icon} size={20} />{id !== 'new' && <span>{name}</span>}</button>)}
  </nav>;
}

export function TouchWorkspaceHeader({ title, onBack, backLabel, onPreview, preparing, busy, actions, onExitFocus, onResearch }) {
  return <header className={`touch-workspace-header${onExitFocus ? ' touch-focus-header' : ''}`}>
    {onResearch && <button type="button" className="touch-back" onClick={onResearch}><Glyph name="stack" size={20} />Research</button>}
    {onBack && <button type="button" className="touch-back" onClick={onBack}>
      <Glyph name="back" size={20} /><span>{backLabel}</span>
    </button>}
    <h1 title={title} className={onExitFocus ? 'chrome-visually-hidden' : undefined}>{title}</h1>
    <button type="button" className="touch-keyboard-dismiss" onPointerDown={event => event.preventDefault()}
      onClick={() => document.activeElement?.blur()}>Done</button>
    {onPreview && <button type="button" className="touch-preview-button" aria-label="Preview PDF"
      onClick={onPreview} disabled={preparing || busy} aria-busy={preparing || undefined}>
      {preparing ? <span className="touch-progress" aria-hidden="true" /> : <Glyph name="preview" size={23} />}
    </button>}
    {actions}
    {onExitFocus && <button type="button" className="touch-preview-button" aria-label="Exit Focus Writing" onClick={onExitFocus}>
      <Glyph name="focus" size={23} />
    </button>}
  </header>;
}

export function TouchLibraryHeader({ title, onLocations, onSearch, onNew, newLabel, onResume, actions }) {
  return <header className="touch-library-header">
    <div className="touch-library-bar">
      <button type="button" aria-label="Library locations" onClick={onLocations}><Glyph name="sidebarLeft" size={24} /></button>
      {actions}
      {onResume && <button type="button" aria-label="Open Current Note" onClick={onResume}><Glyph name="draft" size={23} /></button>}
      {onNew && <button type="button" className="touch-compose" aria-label={newLabel} onClick={onNew}><Glyph name="draft" size={23} /></button>}
    </div>
    <h1 title={title}>{title}</h1>
    {onSearch && <button type="button" className="touch-library-search" onClick={onSearch} aria-haspopup="dialog">
      <Glyph name="search" size={20} /><span>Search cards and manuscripts</span>
    </button>}
  </header>;
}

export function TouchSheet({ title, close, side = false, children }) {
  const dialog = useRef(null);
  useLayoutEffect(() => { dialog.current.showModal(); }, []);
  useWorkspaceSwipe(dialog, true, direction => {
    if (direction !== (side ? 'right' : 'down')) return false;
    close();
    return true;
  }, side ? 'horizontal' : 'vertical');
  return <dialog ref={dialog} className={`touch-sheet${side ? ' touch-library-sheet' : ''}`} aria-label={title}
    onCancel={event => { event.preventDefault(); close(); }}>
    <header data-swipe-handle><h2>{title}</h2><button type="button" aria-label={`Close ${title}`} onClick={close}><Glyph name="close" size={23} /></button></header>
    <div className="touch-sheet-body">{children}</div>
  </dialog>;
}

const formats = [
  ['Undo', 'undo'], ['Heading 2', null, 'H2'], ['Bold', null, 'B'], ['Italic', null, 'I'],
  ['Bulleted list', 'bullet'], ['Checkbox list', 'task'], ['Wiki Link', 'link'],
];

export function TouchFormattingBar({ format, disabled }) {
  return <div className="touch-formatting" role="group" aria-label="Writing format">
    {formats.map(([name, icon, text]) => <button key={name} type="button" disabled={disabled} aria-label={name}
      onPointerDown={event => event.preventDefault()} onClick={() => format(name)}>
      {icon ? <Glyph name={icon} size={21} /> : <span data-format={name}>{text}</span>}
    </button>)}
  </div>;
}
