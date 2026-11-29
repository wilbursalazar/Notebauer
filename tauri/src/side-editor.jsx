import React, { useLayoutEffect, useRef, useState } from 'react';
import { Text } from '@codemirror/state';
import { invoke } from '@tauri-apps/api/core';
import { create as createEditor } from '../../electron/live-editor.mjs';

const normalize = text => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

export default function SideEditor({ tab, active, busy, editors, actions }) {
  const parent = useRef(null);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState('');

  useLayoutEffect(() => {
    let open = true;
    let raw = tab.raw;
    let baseline;
    let timer;
    let pending;
    let failed;
    let revision = 0;
    const editor = createEditor(parent.current, {
      nonce: '',
      changed: update,
      follow: (...args) => actions.current.followLink(...args),
      candidates: () => actions.current.linkCandidates(),
    });

    function hasEdits() {
      return Boolean(baseline && !editor.snapshot().eq(baseline));
    }

    function update() {
      if (!open) return;
      const modified = hasEdits();
      setDirty(modified);
      clearTimeout(timer);
      if (modified && !pending && !failed?.eq(editor.snapshot())) timer = setTimeout(() => void save(), 800);
    }

    function save(manual = false) {
      clearTimeout(timer);
      if (pending) return pending;
      if (!hasEdits()) return Promise.resolve(true);
      const snapshot = editor.snapshot();
      const text = snapshot.toString();
      pending = invoke('save_card', { id: tab.id, expected: raw, text }).then(result => {
        if (!open) return true;
        raw = result.text;
        const normalized = normalize(raw);
        baseline = normalized === text ? snapshot : Text.of(normalized.split('\n'));
        failed = null;
        setStatus(manual ? 'Saved' : 'Autosaved');
        actions.current.sideSaved(result.card);
        return true;
      }).catch(error => {
        failed = snapshot;
        if (open) setStatus(String(error));
        return false;
      }).finally(() => {
        pending = null;
        update();
      });
      return pending;
    }

    async function refresh(exists) {
      const current = ++revision;
      if (!exists) {
        setStatus('This file was removed from the vault. The open text is still available.');
        return;
      }
      if (pending || hasEdits()) return;
      try {
        const result = await invoke('read_card', { id: tab.id });
        if (!open || current !== revision || pending || hasEdits() || result === raw) return;
        raw = result;
        baseline = editor.load(normalize(raw));
        failed = null;
        setStatus('Updated from disk');
        update();
      } catch (error) {
        if (open && current === revision) setStatus(String(error));
      }
    }

    baseline = editor.load(normalize(raw));
    editors.current.set(tab.id, { focus: editor.focus, disable: editor.setDisabled, save, refresh });
    return () => {
      open = false;
      clearTimeout(timer);
      editors.current.delete(tab.id);
      editor.destroy();
    };
  }, [tab.id, tab.raw, editors, actions]);

  useLayoutEffect(() => { editors.current.get(tab.id)?.disable(busy); }, [busy, editors, tab.id]);

  return <div className="side-card-editor" hidden={!active} aria-label={`Beside editor for ${tab.title}`}>
    <div className="side-card-body" ref={parent} />
    <div className="side-card-footer">
      <span role="status">{dirty && (!status || status === 'Saved' || status === 'Autosaved') ? 'Draft' : status}</span>
      <button disabled={!dirty || busy} onClick={() => editors.current.get(tab.id)?.save(true)}>Save beside card</button>
    </div>
  </div>;
}
