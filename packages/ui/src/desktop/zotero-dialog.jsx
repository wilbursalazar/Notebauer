import React, { useEffect, useRef, useState } from 'react';
import { invoke } from './backend.js';

const Highlights = React.lazy(() => import('../../../workshops/src/ZoteroHighlights.jsx'));

function ZoteroModal({ title, close, pending, children }) {
  const dialog = useRef(null);
  useEffect(() => { if (!dialog.current.open) dialog.current.showModal(); }, []);
  return <dialog ref={dialog} className="quick-open zotero-dialog" aria-label={title}
    onClose={close} onCancel={event => { if (pending) event.preventDefault(); }}>
    <h2>{title}</h2>
    {children}
  </dialog>;
}

export function CitationChoice({ title, sources, choose, close }) {
  return <ZoteroModal title="Choose a source" close={close}>
    <p>{title}</p>
    <ul className="zotero-results">
      {sources.map(source => <li key={source.text}><button type="button" onClick={() => choose(source)}>
        <strong>{source.title.replace(/[*_]/g, '')}</strong>
        <small>{[source.library === 'personal' ? 'My Library' : `Group ${source.library}`, source.page, source.label && `Footnote ${source.label}`].filter(Boolean).join(' · ')}</small>
      </button></li>)}
    </ul>
    <div className="actions"><button type="button" onClick={close}>Cancel</button></div>
  </ZoteroModal>;
}

const personal = [{ id: 'personal', name: 'My Library' }];
export const zoteroStyles = [
  ['chicago-notes-bibliography', 'Chicago Notes and Bibliography'],
  ['apa', 'APA'],
  ['modern-language-association', 'MLA'],
];

function collectionOptions(collections, parent = null, depth = 0) {
  return collections.filter(item => item.parent === parent).flatMap(item => [
    { ...item, depth }, ...collectionOptions(collections, item.key, depth + 1),
  ]);
}

export default function ZoteroPicker({ style, choose, close, book = false, read = false, highlights }) {
  const [passages, setPassages] = useState(null);
  const [libraries, setLibraries] = useState(personal);
  const [library, setLibrary] = useState('personal');
  const [collections, setCollections] = useState([]);
  const [collection, setCollection] = useState('');
  const [query, setQuery] = useState('');
  const [fullText, setFullText] = useState(false);
  const [results, setResults] = useState([]);
  const [start, setStart] = useState(0);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [locator, setLocator] = useState('');
  const [pdfPage, setPdfPage] = useState('');
  const [resolved, setResolved] = useState(null);
  const [attachment, setAttachment] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let current = true;
    invoke('zotero_libraries').then(found => { if (current) setLibraries(found); }, () => {});
    return () => { current = false; };
  }, [reload]);
  useEffect(() => {
    let current = true;
    invoke('zotero_collections', { library }).then(found => { if (current) setCollections(found); }, () => {});
    return () => { current = false; };
  }, [library, reload]);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    const timer = setTimeout(async () => {
      try {
        const found = await invoke('zotero_search', { library, collection: collection || null, query, fullText, start });
        if (current) setResults(found);
      } catch (error) { if (current) setError(String(error)); }
      finally { if (current) setLoading(false); }
    }, query ? 170 : 0);
    return () => { current = false; clearTimeout(timer); };
  }, [library, collection, query, fullText, start, reload]);

  function reset() {
    setResolved(null);
    setSelected(null);
    setStart(0);
    setLoading(true);
  }

  async function cite(event) {
    event.preventDefault();
    if (!selected || pending || loading) return;
    setPending(true);
    setError('');
    try {
      const source = resolved ? { ...resolved, attachment: attachment === 'text' ? null : attachment }
        : await invoke('zotero_source', { library: selected.library, key: selected.key, style, attachmentOnly: false });
      if (!resolved && (highlights || read || locator.trim()) && source.attachments.length > 1) {
        setAttachment('');
        setResolved(source);
      } else if (highlights) {
        if (!source.attachment) throw Error('No PDF or EPUB found. Attach a file in Zotero and refresh.');
        setPassages({ source, rows: await highlights.load(source) });
      } else await choose(source, locator, pdfPage);
    } catch (error) { setError(String(error)); }
    finally { setPending(false); }
  }

  return <ZoteroModal title={highlights ? 'Zotero Highlights' : read ? 'Read from Zotero' : book ? 'Choose a Zotero Source' : 'Add Zotero citation'} close={close} pending={pending}>
    {passages ? <React.Suspense fallback={<p>Loading highlights…</p>}>
      <Highlights {...passages} close={close} back={() => setPassages(null)}
        insert={(rows, options) => highlights.insert(passages.source, rows, options)} />
    </React.Suspense> : <form onSubmit={cite} className="zotero-form">
      <div className="zotero-search">
        <label>Library<select value={library} disabled={pending} onChange={event => {
          reset(); setCollection(''); setCollections([]); setLibrary(event.target.value);
        }}>
          {libraries.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label>Search<input type="search" autoFocus value={query} disabled={pending} placeholder="Title, author, or year"
          onChange={event => { reset(); setQuery(event.target.value); }} /></label>
      </div>
      {collections.length > 0 && <label>Collection<select value={collection} disabled={pending}
        onChange={event => { reset(); setCollection(event.target.value); }}>
        <option value="">All collections</option>
        {collectionOptions(collections).map(item => <option key={item.key} value={item.key}>{'  '.repeat(item.depth)}{item.name}</option>)}
      </select></label>}
      <label className="zotero-full-text"><input type="checkbox" checked={fullText} disabled={pending}
        onChange={event => { reset(); setFullText(event.target.checked); }} /> Search full text</label>
      {error && <p role="alert">{error}</p>}
      {loading ? <p role="status">Searching Zotero…</p> : !error && !results.length ? <p>No matching Zotero items.</p> : null}
      {!loading && results.length > 0 && <ul className="zotero-results">
        {results.slice(0, 40).map(item => <li key={item.key}><button type="button" aria-pressed={item.key === selected?.key} disabled={pending}
          onClick={() => { setResolved(null); setSelected(item); }}>
          <strong>{item.title || item.key}</strong>
          <small>{[item.author, item.date].filter(Boolean).join(' · ')}</small>
        </button></li>)}
      </ul>}
      {(start > 0 || results.length > 40) && <div className="actions">
        <button type="button" disabled={!start || pending || loading} onClick={() => { setSelected(null); setResolved(null); setStart(start - 40); }}>Previous</button>
        <button type="button" disabled={results.length <= 40 || pending || loading} onClick={() => { setSelected(null); setResolved(null); setStart(start + 40); }}>Next</button>
      </div>}
      {!highlights && !book && !read && <label>Page or location<input value={locator} disabled={pending} placeholder="Optional" maxLength={120}
        onChange={event => { setLocator(event.target.value); setPdfPage(''); setResolved(null); }} /></label>}
      {locator.trim() && !resolved && <label>PDF page, if different<input value={pdfPage} disabled={pending}
        inputMode="numeric" pattern="[1-9][0-9]*" maxLength={8} placeholder="Optional"
        onChange={event => setPdfPage(event.target.value)} /></label>}
      {resolved && <label>Choose an attachment<select autoFocus required disabled={pending} value={attachment}
        onChange={event => setAttachment(event.target.value)}>
        <option value="" disabled>Choose an attachment</option>
        {resolved.attachments.map(item => <option key={item.key} value={item.key}>{item.title || item.key}</option>)}
        {!highlights && <option value="text">{read ? 'Open the Zotero item' : 'Keep the page as text'}</option>}
      </select></label>}
      <div className="actions">
        {error && <button type="button" disabled={pending} onClick={() => { reset(); setReload(value => value + 1); }}>Refresh</button>}
        <button type="button" onClick={close} disabled={pending}>Cancel</button>
        <button className="primary" disabled={!selected || pending || loading}>{pending ? 'Loading…' : highlights ? 'View highlights' : read ? 'Read' : book ? 'Use Source' : 'Insert Citation'}</button>
      </div>
    </form>}
  </ZoteroModal>;
}
