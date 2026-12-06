// The quick capture panel (Swift's CaptureView): a title and a thought; Return saves a Quick card,
// ⌘Return saves from the thought, Esc closes. Saving goes straight to the vault's Quick folder.
import React, { useEffect, useRef, useState } from 'react';
import { getCurrentWindow, invoke } from './backend.js';
import { Glyph } from './icons.jsx';
import './quick-capture-window.css';

export default function QuickCaptureWindow() {
  const [title, setTitle] = useState('');
  const [thought, setThought] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const titleField = useRef(null);

  useEffect(() => {
    document.title = 'Quick card';
    titleField.current?.focus();
    const refocus = () => { if (!document.activeElement || document.activeElement === document.body) titleField.current?.focus(); };
    window.addEventListener('focus', refocus);
    return () => window.removeEventListener('focus', refocus);
  }, []);

  const close = () => void getCurrentWindow().destroy();

  async function save() {
    if (saving) return;
    setSaving(true);
    try {
      const name = await invoke('quick_capture', { title, thought });
      setMessage(`Saved ${name}`);
      setTitle('');
      setThought('');
      setTimeout(close, 350);
    } catch (error) {
      setMessage(String(error).replace(/^Error: /, ''));
      setSaving(false);
    }
  }

  return <main className="quick-capture" onKeyDown={event => {
    if (event.key === 'Escape') { event.preventDefault(); close(); }
    else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void save(); }
  }}>
    <header>
      <Glyph name="bolt" size={13} />
      <span className="quick-capture-kind">Quick card</span>
      <span className={`quick-capture-message${message.startsWith('Saved') ? '' : ' problem'}`} role="status">{message}</span>
    </header>
    <input ref={titleField} className="quick-capture-title" placeholder="Title" aria-label="Title" value={title}
      onChange={event => setTitle(event.target.value)}
      onKeyDown={event => { if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey && !event.nativeEvent.isComposing) { event.preventDefault(); void save(); } }} />
    <hr />
    <textarea className="quick-capture-thought" placeholder="A thought (optional)" aria-label="A thought" value={thought}
      onChange={event => setThought(event.target.value)} />
    <footer>
      <span>Return saves to Quick · ⌘Return from the thought · Esc closes</span>
      <button type="button" className="primary" disabled={saving} onClick={() => void save()}>Save</button>
    </footer>
  </main>;
}
