import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { newFlashcard, useCanMakeFlashcards } from './flashcard-box.jsx';
import { captureMarkdown, heading } from './capture-text.js';

export { captureMarkdown };
export const flashcardFromClip = (type, words, card) => newFlashcard({ type, front: type === 'cloze' ? words : '', back: type === 'cloze' ? '' : words,
  place: card.id, label: card.title, source: { card: card.id, title: card.title } });

// library: the vault's source cards ({ id, title }); chooseSource(id) reads one as a source; newSource() opens New Source….
export default function CaptureDialog({ request, vault, save, chooseVault, close, library = [], chooseSource, newSource, className = '' }) {
  const dialog = useRef(null);
  const body = useRef(null);
  const [title, setTitle] = useState(request.clip?.title || '');
  const [text, setText] = useState((!request.clip?.selection && !request.clip?.direct && request.clip?.pageText) || request.clip?.text || '');
  const [page, setPage] = useState('');
  const [attachment, setAttachment] = useState(request.source?.attachment ?? '');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const refocus = useRef(false);
  const [saveSnapshot, setSaveSnapshot] = useState(() => localStorage.getItem('save-web-snapshot') !== 'false');
  const [source, setSource] = useState(request.source);
  const [sourceId, setSourceId] = useState(request.sourceId ?? '');
  const clip = request.clip;
  const article = clip?.source && !clip.direct && !clip.selection && Boolean(clip.pageText?.trim() || clip.text?.trim());
  const canSaveSnapshot = !article && Boolean(clip?.source && (clip.pageText?.trim() || (!clip.selection && clip.text?.trim())));
  // A passage can become a flashcard as it arrives: its card is saved with the source, and the flashcard links to that card.
  const passage = Boolean(source || clip?.selection), flashcards = useCanMakeFlashcards() && passage;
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
      const made = event.nativeEvent.submitter?.value, words = text.trim();
      const card = await save(source || clip?.source ? 'research' : 'quick', captureMarkdown({
        title: title.trim() || defaultTitle, text, clip, source: source ? { ...source, attachment } : null, page,
      }), Boolean(source && event.nativeEvent.submitter?.value === 'another'), canSaveSnapshot && saveSnapshot ? clip : null);
      if (canSaveSnapshot) localStorage.setItem('save-web-snapshot', String(saveSnapshot));
      if (card && (made === 'basic' || made === 'cloze')) flashcardFromClip(made, words, card);
      if (source && event.nativeEvent.submitter?.value === 'another') {
        setTitle(''); setText(''); setPage(''); refocus.current = true;
      }
    } catch (error) { setError(String(error)); }
    finally { setPending(false); }
  }
  return <dialog ref={dialog} className={`quick-open capture-dialog ${className}`} aria-label={label}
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
        {vault && flashcards && [['basic', 'Flashcard', 'Save the card, then write a question for this passage'], ['cloze', 'Cloze', 'Save the card, then hide words in this passage']].map(([type, name, hint]) =>
          <button key={type} type="submit" value={type} title={hint} disabled={pending || !text.trim()}>{name}</button>)}
        {vault && source && <button type="submit" value="another" disabled={pending || !(title.trim() || text.trim())}>Save and Add Another</button>}
        {vault && <button className="primary" type="submit" disabled={pending || !(title.trim() || text.trim())}>{pending ? 'Saving…' : article ? 'Save Source' : 'Save Card'}</button>}
      </div>
    </form>
  </dialog>;
}
