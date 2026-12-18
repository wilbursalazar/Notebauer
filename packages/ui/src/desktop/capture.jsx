import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { formatZoteroCitation } from './zotero-citations.js';
import { typedCitation } from '../shared/same-source.mjs';

const heading = text => text.trim().replace(/\s+/g, ' ');
const linkLabel = text => heading(text).replace(/[\[\]\\]/g, '\\$&');
const literalWebText = text => text.replace(/[\\`*_\[\]<>~]/g, '\\$&');

export function captureMarkdown({ title, text, clip, source, page }) {
  const hasCitation = Boolean(clip?.source || source);
  const quoted = clip?.selection || source;
  const original = clip?.source ? literalWebText(text.trim()) : text.trim();
  const body = quoted ? original.split(/\r?\n/).map(line => '> ' + line.trimEnd()).join('\n') : original;
  if (source?.typed && source.form === 'line') return `# ${heading(title)}\n\n${body}${body ? '\n\n' : ''}Source: ${typedCitation(source, page)}\n`
    + (source.link ? `Source card: ${source.link}\n` : '');
  const citation = source?.typed ? typedCitation(source, page) : source ? formatZoteroCitation(source, page) : clip?.source
    ? [clip.author && literalWebText(heading(clip.author)), `[${linkLabel(clip.title || clip.source)}](<${clip.source}>)`,
      clip.site && literalWebText(heading(clip.site)), clip.published && literalWebText(heading(clip.published))].filter(Boolean).join(', ') + '.'
    : '';
  return `# ${heading(title)}\n\n${body}${hasCitation && body ? '[^1]' : ''}${hasCitation && !body ? 'Source: ' : ''}${citation ? (body ? '\n\n[^1]: ' : '') + citation : ''}\n`;
}

// library: the vault's source cards ({ id, title }); chooseSource(id) reads one as a source; newSource() opens New Source….
export default function CaptureDialog({ request, vault, save, chooseVault, close, library = [], chooseSource, newSource }) {
  const dialog = useRef(null);
  const body = useRef(null);
  const [title, setTitle] = useState(request.clip?.title || '');
  const [text, setText] = useState((!request.clip?.selection && request.clip?.pageText) || request.clip?.text || '');
  const [page, setPage] = useState('');
  const [attachment, setAttachment] = useState(request.source?.attachment ?? '');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const refocus = useRef(false);
  const [saveSnapshot, setSaveSnapshot] = useState(() => localStorage.getItem('save-web-snapshot') !== 'false');
  const [source, setSource] = useState(request.source);
  const [sourceId, setSourceId] = useState(request.sourceId ?? '');
  const clip = request.clip;
  const article = clip?.source && !clip.selection && Boolean(clip.pageText?.trim() || clip.text?.trim());
  const canSaveSnapshot = !article && Boolean(clip?.source && (clip.pageText?.trim() || (!clip.selection && clip.text?.trim())));
  const label = source ? 'New card from the same book' : clip?.source ? 'Send to Notebauer' : 'Quick Add';
  const defaultTitle = heading(text).slice(0, 80);
  // Save and Add Another: back to the passage once the fields are enabled again (a disabled field can't take focus).
  useEffect(() => { if (!pending && refocus.current) { refocus.current = false; body.current?.focus(); } }, [pending]);
  useLayoutEffect(() => { dialog.current.showModal(); (clip ? dialog.current.querySelector('input') : body.current)?.focus(); }, []);
  async function submit(event) {
    event.preventDefault();
    if (pending || !vault) return;
    setError('');
    setPending(true);
    try {
      if (article) {
        await save('web-source', text, false, { ...clip, title: title.trim() || defaultTitle, pageText: text, text });
        return;
      }
      await save(source || clip?.source ? 'research' : 'quick', captureMarkdown({
        title: title.trim() || defaultTitle, text, clip, source: source ? { ...source, attachment } : null, page,
      }), Boolean(source && event.nativeEvent.submitter?.value === 'another'), canSaveSnapshot && saveSnapshot ? clip : null);
      if (canSaveSnapshot) localStorage.setItem('save-web-snapshot', String(saveSnapshot));
      if (source && event.nativeEvent.submitter?.value === 'another') {
        setTitle(''); setText(''); setPage(''); refocus.current = true;
      }
    } catch (error) { setError(String(error)); }
    finally { setPending(false); }
  }
  return <dialog ref={dialog} className="quick-open capture-dialog" aria-label={label}
    onCancel={event => { if (pending) event.preventDefault(); }} onClose={close}>
    <h2>{label}</h2>
    <form onSubmit={submit} onKeyDown={event => {
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && vault && !pending && (title.trim() || text.trim())) {
        event.preventDefault();
        event.currentTarget.requestSubmit();
      }
    }}>
      {source && library.length > 0 && chooseSource && <label>Source <select value={sourceId} disabled={pending} onChange={async event => {
        const id = event.target.value;
        if (id === '\u0000new') { newSource?.(); return; }
        try { const chosen = id ? await chooseSource(id) : request.source; if (chosen) { setSource(chosen); setSourceId(id); } }
        catch (failure) { setError(String(failure)); }
      }}>
        {!request.sourceId && <option value="">{request.source.label ?? [request.source.author, request.source.title].filter(Boolean).join(' · ')}</option>}
        {library.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        {newSource && <option value={'\u0000new'}>New Source…</option>}
      </select></label>}
      {(source || clip?.source) && <p className="capture-source">{source ? source.label ?? [source.author, source.title].filter(Boolean).join(' · ') : clip.source}</p>}
      <label>Title <input value={title} onChange={event => setTitle(event.target.value)} maxLength={250} placeholder={defaultTitle || 'Optional'} disabled={pending} /></label>
      <label>{source || clip?.selection ? 'Passage' : 'Text'} <textarea ref={body} rows={source ? 5 : 8} value={text}
        onChange={event => setText(event.target.value)} disabled={pending} /></label>
      {canSaveSnapshot && <label className="capture-snapshot"><input type="checkbox" checked={saveSnapshot}
        onChange={event => setSaveSnapshot(event.target.checked)} disabled={pending} /> Save a searchable PDF of the page</label>}
      {source && <label>Page or location <input value={page} onChange={event => setPage(event.target.value)} maxLength={120} disabled={pending} /></label>}
      {source?.attachments?.length > 1 && <label>Attachment <select value={attachment} disabled={pending}
        onChange={event => setAttachment(event.target.value)}>
        <option value="">Keep the page as text</option>
        {source.attachments.map(file => <option key={file.key} value={file.key}>{file.title || file.key}</option>)}
      </select></label>}
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <button type="button" disabled={pending} onClick={close}>Cancel</button>
        {!vault && <button type="button" onClick={chooseVault}>Choose a Vault…</button>}
        {vault && source && <button type="submit" value="another" disabled={pending || !(title.trim() || text.trim())}>Save and Add Another</button>}
        {vault && <button className="primary" type="submit" disabled={pending || !(title.trim() || text.trim())}>{pending ? 'Saving…' : article ? 'Save Source' : 'Save Card'}</button>}
      </div>
    </form>
  </dialog>;
}
