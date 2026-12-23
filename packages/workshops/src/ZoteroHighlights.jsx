import React, { useState } from 'react';
import './ZoteroHighlights.css';

export default function ZoteroHighlights({ source, rows, back, insert, close }) {
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState(new Set());
  const [comments, setComments] = useState(true);
  const [tags, setTags] = useState(false);
  const [reader, setReader] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const terms = query.toLowerCase().trim().split(/\s+/);
  const visible = rows.filter(row => {
    const haystack = [row.label, row.text, row.note, ...row.tags].join(' ').toLowerCase();
    return terms.every(term => haystack.includes(term));
  });
  const fresh = visible.filter(row => !row.imported);
  const selected = rows.filter(row => chosen.has(row.id));
  const hidden = selected.length - visible.filter(row => chosen.has(row.id)).length;
  async function submit() {
    setPending(true);
    try { await insert(selected, { comments, tags, reader }); }
    catch (err) { setError(err.message || String(err)); setPending(false); }
  }
  return <div className="zh-picker">
    <strong>{source.title}</strong>
    <small>{[source.author, source.date, source.attachments.find(a => a.key === source.attachment)?.title].filter(Boolean).join(' · ')}</small>
    <input autoFocus type="search" aria-label="Filter highlights" placeholder="Find text, comments, tags or a page" value={query}
      onChange={e => setQuery(e.target.value)} />
    <div className="zh-actions">
      <span role="status">{fresh.length} new{visible.length > fresh.length ? ` · ${visible.length - fresh.length} already added` : ''}</span>
      <button disabled={!fresh.length} onClick={() => setChosen(new Set([...chosen, ...fresh.map(r => r.id)]))}>Select new</button>
      <button disabled={!chosen.size} onClick={() => setChosen(new Set())}>Clear</button>
    </div>
    <div className="zh-list">
      {!visible.length && <p>{rows.length ? 'No matching highlights.' : 'No text highlights or underlines in this attachment. Check the other attachments or annotate the file in Zotero.'}</p>}
      {visible.map(row => <label key={row.id} style={{ borderInlineStartColor: row.color || 'var(--border)' }}>
        <input type="checkbox" disabled={row.imported || pending} checked={row.imported || chosen.has(row.id)}
          onChange={e => { const next = new Set(chosen); if (e.target.checked) next.add(row.id); else next.delete(row.id); setChosen(next); }} />
        <span><b>{row.label}{row.imported ? ' · Already added' : ''}</b>
          <span>{row.text}</span>
          {row.note && <em>{row.note}</em>}
          {row.tags.length > 0 && <small>{row.tags.join(' · ')}</small>}
        </span>
      </label>)}
    </div>
    <div className="zh-options">
      <label><input type="checkbox" checked={comments} onChange={e => setComments(e.target.checked)} />Comments</label>
      <label><input type="checkbox" checked={tags} onChange={e => setTags(e.target.checked)} />Tags</label>
      <label>Links open in <select value={reader ? 'reader' : 'zotero'} onChange={e => setReader(e.target.value === 'reader')}>
        <option value="zotero">Zotero</option><option value="reader">Reader</option>
      </select></label>
    </div>
    {hidden > 0 && <p>{hidden} selected outside this filter</p>}
    {error && <p role="alert">{error}</p>}
    <div className="actions">
      <button onClick={back} disabled={pending}>Back</button>
      <button onClick={close} disabled={pending}>Cancel</button>
      <button className="primary" disabled={!chosen.size || pending} onClick={submit}>
        {pending ? 'Inserting…' : chosen.size ? 'Insert ' + chosen.size + (chosen.size === 1 ? ' passage' : ' passages') : 'Insert at cursor'}
      </button>
    </div>
  </div>;
}
