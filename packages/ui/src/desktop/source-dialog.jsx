import React, { useLayoutEffect, useRef, useState } from 'react';
import { formatSource } from '../shared/same-source.mjs';

const FIELDS = [
  ['author', 'Author', 'e.g. Augustine'], ['title', 'Title', 'e.g. Confessions'], ['journal', 'Journal', 'For an article only'], ['translator', 'Translator', 'Optional'],
  ['editor', 'Editor', 'Optional'], ['place', 'Place', 'e.g. Oxford'], ['publisher', 'Publisher', 'e.g. Oxford University Press'],
  ['year', 'Year', 'e.g. 1991'], ['url', 'Web address', 'Optional'],
];

// *Title* in the preview as italics, the way the card shows it.
const withItalics = text => text.split(/(\*[^*]+\*)/).map((part, index) =>
  /^\*[^*]+\*$/.test(part) ? <em key={index}>{part.slice(1, -1)}</em> : part);

// New Source…: a source card in the Bibliography folder. Its Source line is built from the fields
// (Chicago note style) unless a citation is pasted as written.
// initial: { fields, pasted } (from Zotero or the open card's Source line); lookup(value) → fields or null; fromZotero() opens the picker.
export default function SourceDialog({ save, close, initial = null, lookup, fromZotero }) {
  const dialog = useRef(null);
  const [fields, setFields] = useState(initial?.fields ?? {});
  const [pasted, setPasted] = useState(initial?.pasted ?? '');
  const [identifier, setIdentifier] = useState('');
  const [looking, setLooking] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  useLayoutEffect(() => { dialog.current.showModal(); dialog.current.querySelector('input')?.focus(); }, []);
  async function lookUp() {
    if (!identifier.trim() || looking) return;
    setLooking(true);
    setError('');
    try {
      const found = await lookup(identifier);
      if (!found) setError('Nothing was found for that ISBN or DOI. Fill in the fields instead.');
      else { setFields(Object.fromEntries(Object.entries(found).filter(([, value]) => value))); setPasted(''); }
    } catch (failure) { setError(String(failure?.message ?? failure).replace(/^Error: /, '')); }
    finally { setLooking(false); }
  }
  const citation = pasted.trim() || formatSource(fields);
  const ready = Boolean((fields.title ?? '').trim() || pasted.trim());
  async function submit(event) {
    event.preventDefault();
    if (pending || !ready) return;
    setPending(true);
    setError('');
    try { await save(fields, citation, event.nativeEvent.submitter?.value === 'quotes'); }
    catch (failure) { setError(String(failure)); setPending(false); }
  }
  return <dialog ref={dialog} className="quick-open capture-dialog source-dialog" aria-label="New Source"
    onCancel={event => { if (pending) event.preventDefault(); }} onClose={close}>
    <h2>New Source</h2>
    <form onSubmit={submit}>
      {lookup && <div className="source-lookup">
        <label>ISBN or DOI <input value={identifier} disabled={pending || looking} placeholder="978-0-19-283372-7 or 10.1017/…"
          onChange={event => setIdentifier(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void lookUp(); } }} /></label>
        <button type="button" disabled={pending || looking || !identifier.trim()} onClick={() => void lookUp()}>{looking ? 'Looking Up…' : 'Look Up'}</button>
        {fromZotero && <button type="button" disabled={pending} onClick={fromZotero}>From Zotero…</button>}
      </div>}
      <div className="source-fields">
        {FIELDS.map(([name, label, hint]) => <label key={name}>{label}
          <input value={fields[name] ?? ''} placeholder={hint} disabled={pending} maxLength={300}
            onChange={event => setFields(previous => ({ ...previous, [name]: event.target.value }))} /></label>)}
      </div>
      <label>Or paste the citation as written <input value={pasted} disabled={pending} maxLength={600}
        placeholder="Augustine, Confessions, trans. Henry Chadwick (Oxford: Oxford University Press, 1991)"
        onChange={event => setPasted(event.target.value)} /></label>
      <p className="source-preview" aria-live="polite">{citation ? <>Source: {withItalics(citation.replace(/\.$/, ''))}.</> : 'Enter a title, or paste a citation.'}</p>
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <button type="button" disabled={pending} onClick={close}>Cancel</button>
        <button type="submit" value="save" disabled={pending || !ready}>Save Source</button>
        <button className="primary" type="submit" value="quotes" disabled={pending || !ready}>Save and Add Quotes</button>
      </div>
    </form>
  </dialog>;
}
