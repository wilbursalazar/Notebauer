import { useEffect, useRef } from 'react';

/**
 * ⌘Z and ⇧⌘Z (Ctrl+Y too) for a canvas that is on screen. They are the canvas's wherever the focus is, except in
 * text being written or an open dialog, which have their own.
 */
export function useUndoKeys(undo) {
  const latest = useRef(undo);
  latest.current = undo;
  useEffect(() => {
    const keys = event => {
      if (event.defaultPrevented || event.altKey || !(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase(), redo = key === 'y' && event.ctrlKey && !event.metaKey;
      if ((key !== 'z' && !redo) || event.target.closest?.('input, textarea, [contenteditable=true], .cm-editor, dialog, [role=dialog]')) return;
      event.preventDefault();
      latest.current(redo || event.shiftKey);
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, []);
}
