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
// save(fields, citation, addQuotes, anyway) may answer { duplicate: { id, title } }: the work is already in the library.
export default function SourceDialog({ save, close, initial = null, lookup, fromZotero, openSource, quotes = true }) {
  const dialog = useRef(null);
  const [fields, setFields] = useState(initial?.fields ?? {});
  const [pasted, setPasted] = useState(initial?.pasted ?? '');
  const [identifier, setIdentifier] = useState('');
  const [looking, setLooking] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [duplicate, setDuplicate] = useState(null);
  useLayoutEffect(() => { dialog.current.showModal(); dialog.current.querySelector('input')?.focus(); }, []);
  async function lookUp() {
    if (!identifier.trim() || looking) return;
    setLooking(true);
    setError('');
    try {
      const found = await lookup(identifier);
      if (!found) setError('Nothing was found for that. Fill in the fields instead.');
      else { setFields(Object.fromEntries(Object.entries(found).filter(([, value]) => value))); setPasted(''); setDuplicate(null); }
    } catch (failure) { setError(String(failure?.message ?? failure).replace(/^Error: /, '')); }
    finally { setLooking(false); }
  }
  const citation = pasted.trim() || formatSource(fields);
  const ready = Boolean((fields.title ?? '').trim() || pasted.trim());
  async function submit(event) {
    event.preventDefault();
    if (pending || !ready) return;
    const value = event.nativeEvent.submitter?.value ?? 'save';
    setPending(true);
    setError('');
    try {
      const answer = await save(fields, citation, value === 'quotes' || (value === 'anyway' && duplicate?.quotes), value === 'anyway');
      if (answer?.duplicate) { setDuplicate({ ...answer.duplicate, quotes: value === 'quotes' }); setPending(false); }
    } catch (failure) { setError(String(failure)); setPending(false); }
  }
  const edit = change => { setDuplicate(null); change(); };
  return <dialog ref={dialog} className="quick-open capture-dialog source-dialog" aria-label="New Source"
    onCancel={event => { if (pending) event.preventDefault(); }} onClose={close}>
    <h2>New Source</h2>
    <form onSubmit={submit}>
      {lookup && <div className="source-lookup">
        <label>ISBN, DOI, arXiv ID or web address <input value={identifier} disabled={pending || looking} placeholder="978-0-19-283372-7, 10.1017/…, 2301.01234 or https://…"
          onChange={event => setIdentifier(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void lookUp(); } }} /></label>
        <button type="button" disabled={pending || looking || !identifier.trim()} onClick={() => void lookUp()}>{looking ? 'Looking Up…' : 'Look Up'}</button>
        {fromZotero && <button type="button" disabled={pending} onClick={fromZotero}>From Zotero…</button>}
      </div>}
      <div className="source-fields">
        {FIELDS.map(([name, label, hint]) => <label key={name}>{label}
          <input value={fields[name] ?? ''} placeholder={hint} disabled={pending} maxLength={300}
            onChange={event => { const next = event.target.value; edit(() => setFields(previous => ({ ...previous, [name]: next }))); }} /></label>)}
      </div>
      <label>Or paste the citation as written <input value={pasted} disabled={pending} maxLength={600}
        placeholder="Augustine, Confessions, trans. Henry Chadwick (Oxford: Oxford University Press, 1991)"
        onChange={event => { const next = event.target.value; edit(() => setPasted(next)); }} /></label>
      <p className="source-preview" aria-live="polite">{citation ? <>Source: {withItalics(citation.replace(/\.$/, ''))}.</> : 'Enter a title, or paste a citation.'}</p>
      {error && <p role="alert">{error}</p>}
      {duplicate && <p className="source-duplicate" role="alert">Already in your library as “{duplicate.title}”.{' '}
        {openSource && <button type="button" className="link-button" onClick={() => openSource(duplicate.id)}>Open It</button>}</p>}
      <div className="actions">
        <button type="button" disabled={pending} onClick={close}>Cancel</button>
        {duplicate ? <button type="submit" value="anyway" disabled={pending}>Save Anyway</button> : <>
          <button type="submit" value="save" className={quotes ? undefined : 'primary'} disabled={pending || !ready}>Save Source</button>
          {quotes && <button className="primary" type="submit" value="quotes" disabled={pending || !ready}>Save and Add Quotes</button>}</>}
      </div>
    </form>
  </dialog>;
}
