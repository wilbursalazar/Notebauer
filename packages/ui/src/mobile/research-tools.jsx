// The Workshops' tools on iPhone and iPad, as sheets over the writing: the Research Desk (chapters, themes, sources),
// Cite Source and Cross-reference. The same functions the Mac's Workshops use.
import React, { useEffect, useState } from 'react';
import { deskOverview, deskThemes, cite } from '../../../workshops/src/researchers-workshop.js';
import { referenceEdit, targets } from '../../../workshops/src/writers-workshop.js';
import { invoke } from '../desktop/backend.js';
import { researchProject } from '../desktop/desk-project.js';
import { chapterOrder } from '../desktop/exposition-list.jsx';
import { researchCardText } from '../desktop/manuscript-insertion.js';
import { manuscriptName } from '../desktop/card-library.js';
import { chooseSource, sourceCards } from './new-cards.js';
import { Sheet } from './parts.jsx';

const plural = (count, one) => `${count.toLocaleString()} ${count === 1 ? one : `${one}s`}`;
const said = error => String(error?.message ?? error).replace(/^Error: /, '');
const pageList = pages => (pages.length === 1 && !/[–—-]/.test(pages[0]) ? 'p. ' : 'pp. ') + pages.join(', ');

/** `insert(id)` puts a card's passage at the caret; `open(id)` goes to a chapter's file; `citeSource(card)` cites a source. */
export function DeskSheet({ library, id, book, text, insert, citeSource, open, close }) {
  const [tab, setTab] = useState(() => localStorage.getItem('research-desk-tab') ?? 'chapters');
  const [data, setData] = useState(null);
  const [problem, setProblem] = useState('');
  const [shown, setShown] = useState(null); // a chapter whose unused cards are listed
  const [tag, setTag] = useState(null);
  const [card, setCard] = useState(null);
  useEffect(() => {
    let live = true;
    (async () => {
      const titleOf = file => library.cards.find(item => item.id === file)?.title ?? manuscriptName(file);
      const { boards } = await invoke('read_boards', { vaultKey: library.key });
      const { project, notes } = await researchProject({
        title: book ? book.split('/').pop() : titleOf(id), inBook: Boolean(book), titleOf, boards, cards: library.cards,
        members: book ? (await chapterOrder(library.key, book, library.cards.filter(item => item.manuscript))).ids : [id],
        sources: sourceCards(library.cards).map(source => source.id),
        texts: ids => invoke('read_research_texts', { vaultKey: library.key, ids }), live: file => (file === id ? text() : null),
      });
      if (live) setData({ ...deskOverview(project), notes });
    })().catch(error => { if (live) setProblem(said(error)); });
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const choose = next => { setTab(next); localStorage.setItem('research-desk-tab', next); };
  const read = file => void invoke('read_card', { id: file }).then(raw => { setProblem(''); setCard({ id: file, raw }); }, error => setProblem(said(error)));
  const source = card && sourceCards(library.cards).find(item => item.id === card.id);
  if (card) return <Sheet title={library.cards.find(item => item.id === card.id)?.title ?? manuscriptName(card.id)} close={() => setCard(null)} done="Back">
    <p className="m-desk-text">{researchCardText(card.raw) || 'No text.'}</p>
    {source ? <button className="m-prominent m-desk-insert" onClick={() => citeSource(source)}>Cite…</button>
      : <button className="m-prominent m-desk-insert" onClick={() => { if (insert(card.raw)) close(); else setCard(null); }}>Insert in the Text</button>}
  </Sheet>;

  const unused = data?.chapters.reduce((sum, chapter) => sum + chapter.unused.length, 0) ?? 0;
  const themes = data && tab === 'themes' ? deskThemes(data.notes, tag) : null;
  const theme = themes?.tags.length ? (tag ?? themes.tags[0].tag) : null;
  const groups = theme ? (tag ? themes : deskThemes(data.notes, theme)).groups : [];
  return <Sheet title="Research Desk" close={close}>
    <div className="m-tabs" role="tablist">{[['chapters', 'Chapters'], ['themes', 'Themes'], ['sources', 'Sources']].map(([key, label]) =>
      <button key={key} role="tab" aria-selected={tab === key} onClick={() => choose(key)}>{label}</button>)}</div>
    {problem && <p className="m-problem m-footnote" role="alert">{problem}</p>}
    {!data && !problem && <p className="m-empty">Reading the research…</p>}
    {data && tab === 'chapters' && <>
      <ul className="m-list m-inset m-desk">{data.chapters.map(chapter => <React.Fragment key={chapter.id}>
        <li><button aria-expanded={chapter.unused.length ? shown === chapter.id : undefined}
          onClick={() => (chapter.unused.length ? setShown(shown === chapter.id ? null : chapter.id) : book && chapter.id !== id && open(chapter.id))}>
          <span><span>{chapter.title}</span><small>{[plural(chapter.words, 'word'), chapter.notes ? `${chapter.used} of ${plural(chapter.notes, 'card')} used` : '',
            chapter.pagesMissing ? `${plural(chapter.pagesMissing, 'citation')} without a page` : ''].filter(Boolean).join(' · ')}</small></span></button></li>
        {shown === chapter.id && chapter.unused.map(note => <li key={note.id} className="m-desk-unused"><button onClick={() => read(note.id)}>{note.title}</button></li>)}
      </React.Fragment>)}</ul>
      <p className="m-footnote">{!data.chapters.length ? 'Add headings to divide this into chapters.' : unused ? 'Tap a chapter for the cards it hasn’t used yet.'
        : data.notes.length ? 'Every research card is used in the text.' : 'Cards you add under Research are counted here.'}</p>
    </>}
    {themes && (!theme ? <p className="m-empty">Tag research cards with themes, such as #memory, to see what each source says on them.</p> : <>
      <div className="m-desk-tags" role="group" aria-label="Themes">{themes.tags.map(item =>
        <button key={item.tag} aria-pressed={theme === item.tag} onClick={() => setTag(item.tag)}>#{item.tag} {item.notes}</button>)}</div>
      {groups.map(group => <React.Fragment key={group.source}><h2 className="m-section m-desk-source">{group.source}</h2>
        <ul className="m-list m-inset m-desk">{group.notes.map(note => <li key={note.id}><button onClick={() => read(note.id)}>
          <span><span>{note.title}</span>{note.quote && <small>{note.quote}{note.page && ` (p. ${note.page})`}</small>}</span></button></li>)}</ul></React.Fragment>)}
    </>)}
    {data && tab === 'sources' && <>
      {data.sources.length > 0 && <ul className="m-list m-inset m-desk">{data.sources.map(source => <li key={source.id}><button onClick={() => read(source.id)}>
        <span><span>{source.title}</span><small>{[source.author, source.cites ? `cited ${source.cites === 1 ? 'once' : `${source.cites} times`}` : 'not cited yet',
          source.pages.length ? pageList(source.pages) : '', source.chapters.join(', ')].filter(Boolean).join(' · ')}</small></span></button></li>)}</ul>}
      {data.uncited.length > 0 && <><h2 className="m-section">Cited, but not in your sources</h2>
        <ul className="m-list m-inset">{data.uncited.map(item => <li key={item.label} className="m-row-static"><span className="m-goal-name">{item.label}</span><small className="m-secondary">{item.cites}</small></li>)}</ul></>}
      {!data.sources.length && !data.uncited.length && <p className="m-empty">Nothing is cited yet. Type @ in the text to cite a source.</p>}
    </>}
  </Sheet>;
}

/** Cite Source: choose a source card, then its page. `at`: the words the footnote replaces ("@aug"), or the caret; `source`: already chosen with @. */
export function CiteSheet({ library, editor, at, source = null, close }) {
  const [chosen, setChosen] = useState(source);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState('');
  const [problem, setProblem] = useState('');
  const sources = sourceCards(library.cards);
  async function insert(event) {
    event.preventDefault();
    try {
      const from = await chooseSource(chosen.id, library.cards, id => invoke('read_card', { id }));
      close();
      requestAnimationFrame(() => editor.editAtCursor(text => (at.text === text ? cite(text, at.from, at.to, from, page)
        : cite(text, editor.selectionRange().to, editor.selectionRange().to, from, page)))); // the text changed meanwhile
    } catch (error) { setProblem(said(error)); }
  }
  if (chosen) return <Sheet title={chosen.title} close={() => (source ? close() : setChosen(null))} done={source ? 'Cancel' : 'Back'}>
    <form className="m-name" onSubmit={insert}>
      <input autoFocus aria-label="Page or range" placeholder="Page or range, if you have it" autoCapitalize="none" value={page} onChange={event => setPage(event.target.value)} />
      {problem && <p className="m-problem" role="alert">{problem}</p>}
      <button className="m-prominent">Cite</button>
    </form></Sheet>;
  const words = query.trim().toLowerCase();
  const found = sources.filter(item => item.title.toLowerCase().includes(words));
  return <Sheet title="Cite Source" close={close} done="Cancel">
    {sources.length > 8 && <div className="m-search"><input type="search" placeholder="Find a source" aria-label="Find a source" value={query} onChange={event => setQuery(event.target.value)} /></div>}
    {found.length > 0 && <ul className="m-list m-inset">{found.map(item => <li key={item.id}><button onClick={() => setChosen(item)}>{item.title}</button></li>)}</ul>}
    <p className="m-footnote">{sources.length ? 'You can also type @ and a title in the text.' : 'No sources yet. Make one with New Source… first.'}</p>
  </Sheet>;
}

/** Cross-reference: names a chapter, section, figure or table, and keeps its number right as the text moves. */
export function ReferenceSheet({ editor, close }) {
  const [items] = useState(() => targets(editor.text()));
  const [problem, setProblem] = useState('');
  const add = item => {
    try {
      const edit = referenceEdit(item, editor.selectionRange().to);
      close();
      requestAnimationFrame(() => editor.editAtCursor(() => edit));
    } catch (error) { setProblem(said(error)); }
  };
  return <Sheet title="Cross-reference" close={close} done="Cancel">
    {problem && <p className="m-problem m-footnote" role="alert">{problem}</p>}
    {items.length ? <ul className="m-list m-inset m-desk">{items.map(item => <li key={item.start}><button onClick={() => add(item)}>
      <span><span>{item.label}</span><small>{item.title}</small></span></button></li>)}</ul> : <p className="m-empty">Add a heading, a picture or a table first.</p>}
  </Sheet>;
}
