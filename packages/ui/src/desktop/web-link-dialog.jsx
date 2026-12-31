import React, { useLayoutEffect, useRef, useState } from 'react';
import { webLink } from './web-link.js';

/** ⌘K while writing: the chosen words become a link to the address given. */
export default function WebLinkDialog({ label, save, close }) {
  const dialog = useRef(null);
  const [address, setAddress] = useState('');
  useLayoutEffect(() => { dialog.current.showModal(); }, []);
  const link = webLink(address, label);
  return <dialog ref={dialog} className="library-name-dialog" aria-label="Web Link" onClose={close}>
    <form onSubmit={event => { event.preventDefault(); if (link) { save(link); close(); } }}>
      <h2>Web Link</h2>
      <input autoFocus aria-label="Web address" placeholder="example.com" spellCheck={false} value={address} onChange={event => setAddress(event.target.value)} />
      <div className="library-name-actions">
        <button type="button" onClick={close}>Cancel</button>
        <button type="submit" className="primary" disabled={!link}>Add Link</button>
      </div>
    </form>
  </dialog>;
}
