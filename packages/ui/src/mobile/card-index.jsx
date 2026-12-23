// The Index on iPhone and iPad: subjects A–Z, each with the cards about it, like the index of a book (the Mac's
// ReferenceSheet), and Add to Index… for a card. The same subject cards and backend commands as the Mac.
import React, { useEffect, useState } from 'react';
import { invoke } from '../desktop/backend.js';
import { displayCardTitle } from '../desktop/app-layout.js';
import { Glyph } from '../desktop/icons.jsx';
import { Sheet } from './parts.jsx';
import { settleEditors } from './unsaved.js';
import { fileable, indexRows } from './mobile-model.js';

function useSubjects(cards, query = '') {
  const [subjects, setSubjects] = useState(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => invoke('index_subjects', { query }).then(found => {
      if (live) { setSubjects(indexRows(found, cards)); setProblem(''); }
    }, error => { if (live) setProblem(String(error?.message ?? error)); }), query ? 120 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [cards, query]);
  return [subjects, problem];
}

/** Files a card (or nothing yet) under a subject, made if it is new. What is being written is saved first. */
export async function fileUnder(title, entry = null) {
  const now = await settleEditors();
  const id = entry && now(entry);
  const subject = await invoke('find_index_subject', { title });
  if (subject && subject === id) throw new Error('Choose a different subject for this card.');
  const expected = subject ? await invoke('read_card', { id: subject }) : null;
  return (await invoke('save_index_subject', { title, entry: id, subject, expected })).card;
}

export function IndexList({ library, back, openId, open, newSubject, changed, setStatus }) {
  const [query, setQuery] = useState('');
  const [subjects, problem] = useSubjects(library.cards, query.trim());
  // Keywords of the old Register.md still waiting to become index cards, as the Mac offers.
  const [register, setRegister] = useState(null);
  useEffect(() => {
    let live = true;
    invoke('register_conversion', {}).then(plan => { if (live) setRegister(plan); }, () => {});
    return () => { live = false; };
  }, [library.cards]);
  const names = register ? [...register.creates.map(name => `• New: ${name}`), ...register.merges.map(merge => `• Added to existing: ${merge.subject}`)] : [];
  async function convert() {
    const list = names.slice(0, 30).join('\n') + (names.length > 30 ? '\n…' : '');
    if (!window.confirm(`Turn the register into index cards?\n\n${list}\n\nNew index cards go in the Index folder. Register.md then moves to the Trash.`)) return;
    try {
      await settleEditors();
      await invoke('convert_register', { expected: register.register });
      setRegister(null);
      setStatus(`The register is now ${names.length} index card${names.length === 1 ? '' : 's'}.`);
    } catch (error) { setStatus(String(error?.message ?? error)); }
    void changed(); // even when it stopped halfway: what was made is shown
  }
  return <section className="m-column m-cards m-index" aria-label="Index">
    <header className="m-bar">{back}<h1>Index</h1>
      <button className="m-icon" aria-label="New Subject" title="New Subject" onClick={newSubject}><Glyph name="plus" size={22} /></button></header>
    <div className="m-scroll">
      <h2 className="m-large-title" aria-hidden="true">Index</h2>
      <div className="m-search"><input type="search" placeholder="Search the Index" aria-label="Search the Index" value={query} onChange={event => setQuery(event.target.value)} /></div>
      {names.length > 0 && <p className="m-footnote m-index-register">Register.md has {names.length} keyword{names.length === 1 ? '' : 's'} that can become index cards. <button onClick={() => void convert()}>Review…</button></p>}
      {problem ? <p className="m-problem">{problem}</p> : subjects && !subjects.length && <p className="m-empty">{query.trim() ? 'No matches.'
        : 'No subjects yet. Tap + to make one, or choose Add to Index… in a card’s ⋯ menu.'}</p>}
      <ul className="m-list">{subjects?.map(subject => <li key={subject.id} className="m-subject">
        <button className="m-subject-name" aria-current={openId === subject.id ? 'true' : undefined} onClick={() => open(subject.id)}>{displayCardTitle(subject.title)}</button>
        {subject.links.map((link, place) => <button key={place} className="m-subject-card" disabled={!link.target} aria-current={openId === link.target ? 'true' : undefined}
          onClick={() => open(link.target)}><span>{displayCardTitle(link.title)}</span>{link.number && <span className="m-number">{link.number}</span>}</button>)}
      </li>)}</ul>
    </div>
  </section>;
}

export function AddToIndexSheet({ library, card, filed, close }) {
  const [name, setName] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [subjects] = useSubjects(library.cards);
  const { found, fresh } = fileable(subjects ?? [], name, card.id);
  async function choose(title) {
    if (busy) return;
    setBusy(true);
    try { filed(await fileUnder(title, card.id), title); close(); }
    catch (error) { setProblem(String(error?.message ?? error)); setBusy(false); }
  }
  return <Sheet title="Add to Index" close={close} done="Cancel">
    <form className="m-search" onSubmit={event => { event.preventDefault(); if (fresh) void choose(fresh); else if (found.length === 1 && !found[0].has) void choose(found[0].title); }}>
      <input autoFocus aria-label="Subject" placeholder="Find or name a subject" maxLength={160} value={name} onChange={event => { setName(event.target.value); setProblem(''); }} /></form>
    {problem && <p className="m-problem">{problem}</p>}
    <ul className="m-list m-inset">
      {found.map(subject => <li key={subject.id}><button disabled={busy || subject.has} onClick={() => void choose(subject.title)}>{displayCardTitle(subject.title)}
        {subject.has ? <span className="m-count" aria-label="Already here"><Glyph name="check" size={18} /></span> : <span className="m-count">{subject.links.length}</span>}</button></li>)}
      {fresh && subjects && <li><button disabled={busy} onClick={() => void choose(fresh)}><Glyph name="plus" className="m-glyph" />New Subject “{fresh}”</button></li>}
    </ul>
    {subjects && !subjects.length && !fresh && <p className="m-empty">Name the first subject, such as “Memory”.</p>}
  </Sheet>;
}
