import React, { useEffect, useRef, useState } from 'react';
import { invoke } from './backend.js';
import { headerOf } from './saved-header.js';

const body = text => text.slice(headerOf(text).length);

export default function FileHistory({ file, close, restore }) {
  const dialog = useRef(null);
  const [dates, setDates] = useState(null);
  const [name, setName] = useState('');
  const [previous, setPrevious] = useState();
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    dialog.current.showModal();
    invoke('snapshots_list').then(list => {
      setDates(list ?? []);
      setName(list?.[0]?.name ?? '');
    }, error => setMessage(String(error)));
  }, []);
  useEffect(() => {
    if (!name) return;
    let current = true;
    setMessage('');
    invoke('snapshot_markdown', { name, id: file.id }).then(text => {
      if (current) setPrevious(text === null ? null : body(text.replace(/\r\n?/g, '\n')));
    }, error => { if (current) setMessage(String(error)); });
    return () => { current = false; };
  }, [name, file.id]);
  const now = body(file.snapshot.toString());
  const same = previous === now;
  async function apply() {
    if (!window.confirm('Restore the text from ' + name + '? Current metadata stays in place. You can undo this edit.')) return;
    setSaving(true);
    try { await restore(previous); close(); }
    catch (error) { setMessage(String(error)); setSaving(false); }
  }
  return <dialog ref={dialog} className="library-name-dialog file-history" aria-label="File History"
    onCancel={event => { event.preventDefault(); if (!saving) close(); }}>
    <h2>File History</h2>
    <div className="history-path">{file.id}</div>
    {dates?.length > 0 && <>
      <select aria-label="Snapshot date" value={name} disabled={saving} onChange={event => {
        setPrevious(undefined);
        setName(event.target.value);
      }}>{dates.map(item => <option key={item.name} value={item.name}>{item.date}</option>)}</select>
      <div className="history-columns">
        <section><strong>Snapshot</strong><pre>{previous === null ? 'No file at this path on this date.' : previous ?? (message ? '' : 'Loading…')}</pre></section>
        <section><strong>Current</strong><pre>{now}</pre></section>
      </div>
    </>}
    <p role="status">{message || (dates?.length === 0 ? 'No snapshots yet. Take one in Settings → Folders.' :
      same ? 'The text is identical.' : 'Restoring replaces only the text. Current metadata and other files stay unchanged.')}</p>
    <div className="library-name-actions">
      <button disabled={saving} onClick={close}>Cancel</button>
      <button className="primary" disabled={saving || previous == null || same || Boolean(message)} onClick={apply}>Restore Text</button>
    </div>
  </dialog>;
}
