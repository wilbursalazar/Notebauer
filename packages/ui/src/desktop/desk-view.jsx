// Research Desk (Researcher's Workshop): the open manuscript, or its book, as a research project.
// Chapters: how far each is and the research it hasn't used yet. Themes: what each source says on a
// tag, side by side. Sources: every work cited, where and at which pages, and citations to check.
import React, { useEffect, useState } from 'react';

const plural = (count, one, many = one + 's') => `${count.toLocaleString()} ${count === 1 ? one : many}`;
const pageList = pages => pages.length ? (pages.length === 1 && !/[–—-]/.test(pages[0]) ? 'p. ' : 'pp. ') + pages.join(', ') : '';

/**
 * load() → { overview, notes } (the workshop's deskOverview, and every research card once as { id, raw });
 * themes(notes, tag) → the workshop's deskThemes; openCard(id) opens a card beside; close() goes back to writing.
 */
export default function DeskView({ load, themes, openCard, close, revision }) {
  const [tab, setTab] = useState(() => localStorage.getItem('research-desk-tab') ?? 'chapters');
  const [data, setData] = useState(null);
  const [problem, setProblem] = useState('');
  const [open, setOpen] = useState(() => new Set());
  const [tag, setTag] = useState(null);
  const [theme, setTheme] = useState(null);
  useEffect(() => {
    let live = true;
    load().then(result => { if (live) { setData(result); setProblem(''); } }, error => { if (live) setProblem(String(error?.message ?? error)); });
    return () => { live = false; };
  }, [revision]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!data) return;
    let live = true;
    themes(data.notes, tag).then(result => {
      if (!live) return;
      setTheme(result);
      if (!tag && result.tags.length) setTag(result.tags[0].tag);
    }, () => {});
    return () => { live = false; };
  }, [data, tag]); // eslint-disable-line react-hooks/exhaustive-deps
  const choose = next => { setTab(next); localStorage.setItem('research-desk-tab', next); };
  const overview = data?.overview;
  const unusedTotal = overview?.chapters.reduce((sum, chapter) => sum + chapter.unused.length, 0) ?? 0;
  const missingTotal = overview?.chapters.reduce((sum, chapter) => sum + chapter.pagesMissing, 0) ?? 0;

  return <section className="flash-view desk-view" aria-label="Research Desk">
    <header className="flash-bar">
      <span className="flash-title">{overview?.title ?? 'Research Desk'}</span>
      {overview && <span className="desk-summary">{plural(overview.words, 'word')} · {plural(overview.chapters.length, 'chapter')} · {plural(overview.sources.length, 'source')}</span>}
      <span className="flash-spacer" />
      <div className="desk-tabs" role="tablist">
        {[['chapters', 'Chapters'], ['themes', 'Themes'], ['sources', 'Sources']].map(([key, label]) =>
          <button key={key} type="button" role="tab" className="flash-quiet" aria-selected={tab === key} aria-pressed={tab === key} onClick={() => choose(key)}>{label}</button>)}
      </div>
      <button type="button" className="flash-done" onClick={close} title="Back to writing">Done</button>
    </header>
    {problem && <p className="flash-problem" role="status">{problem}</p>}
    {!overview ? <div className="flash-empty">{problem ? '' : 'Reading the project…'}</div> : <div className="desk-body">

      {tab === 'chapters' && <>
        <p className="desk-lede">{unusedTotal ? `${plural(unusedTotal, 'research card')} not used in the text yet.` : 'Every research card is used in the text.'}
          {missingTotal > 0 && ` ${plural(missingTotal, 'citation')} without a page.`}</p>
        <table className="desk-table">
          <thead><tr><th>Chapter</th><th>Words</th><th>Research used</th><th>Sources</th><th>Citations</th></tr></thead>
          <tbody>{overview.chapters.map(chapter => {
            const expanded = open.has(chapter.id);
            return <React.Fragment key={chapter.id}>
              <tr className={chapter.unused.length ? 'has-unused' : undefined}>
                <th scope="row">{chapter.unused.length ? <button type="button" className="desk-expand" aria-expanded={expanded}
                  onClick={() => setOpen(previous => { const next = new Set(previous); if (next.has(chapter.id)) next.delete(chapter.id); else next.add(chapter.id); return next; })}>
                  <span aria-hidden="true">{expanded ? '▾' : '▸'}</span> {chapter.title}</button> : <span className="desk-chapter">{chapter.title}</span>}</th>
                <td>{chapter.words.toLocaleString()}</td>
                <td>{chapter.notes ? <><meter min="0" max={chapter.notes} value={chapter.used} /> {chapter.used} of {chapter.notes}</> : <span className="desk-none">None</span>}</td>
                <td>{chapter.sources || <span className="desk-none">—</span>}</td>
                <td>{chapter.cited || <span className="desk-none">—</span>}{chapter.pagesMissing > 0 && <span className="desk-flag" title="Citations without a page number"> · {chapter.pagesMissing} need a page</span>}</td>
              </tr>
              {expanded && <tr className="desk-unused"><td colSpan="5">
                <span className="desk-unused-label">Not used yet</span>
                {chapter.unused.map(note => <button key={note.id} type="button" className="desk-card" onClick={() => openCard(note.id)} title={note.id}>{note.title}</button>)}
              </td></tr>}
            </React.Fragment>;
          })}</tbody>
        </table>
        {!overview.chapters.length && <p className="desk-empty">Add headings to the exposition to divide it into chapters.</p>}
      </>}

      {tab === 'themes' && (!theme ? <div className="flash-empty">Reading the research…</div> : !theme.tags.length
        ? <p className="desk-empty">Tag research cards with themes (#memory, #desire) to compare what each source says on them.</p> : <>
        <div className="desk-tags" role="group" aria-label="Themes">
          {theme.tags.map(item => <button key={item.tag} type="button" className="desk-tag" aria-pressed={tag === item.tag} onClick={() => setTag(item.tag)}
            title={`${plural(item.notes, 'card')} from ${plural(item.sources, 'source')}`}>#{item.tag} <span>{item.notes}</span></button>)}
        </div>
        <div className="desk-columns">
          {theme.groups.map(group => <section key={group.source} className="desk-column">
            <h3>{group.source}</h3>
            {group.notes.map(note => <button key={note.id} type="button" className="desk-note" onClick={() => openCard(note.id)} title={note.id}>
              <strong>{note.title}</strong>{note.quote && <span>{note.quote}</span>}{note.page && <small>p. {note.page}</small>}
            </button>)}
          </section>)}
        </div>
      </>)}

      {tab === 'sources' && <>
        {overview.uncited.length > 0 && <div className="desk-check">
          <h3>Cited but not in your sources</h3>
          <ul>{overview.uncited.map(item => <li key={item.label}>{item.label} <span className="desk-none">· {plural(item.cites, 'citation')}</span></li>)}</ul>
        </div>}
        {overview.sources.length ? <table className="desk-table">
          <thead><tr><th>Source</th><th>Cited</th><th>Pages</th><th>Chapters</th><th>Research cards</th></tr></thead>
          <tbody>{overview.sources.map(source => <tr key={source.id} className={!source.cites ? 'is-uncited' : undefined}>
            <th scope="row"><button type="button" className="desk-source" onClick={() => openCard(source.id)}>
              <span>{source.title}</span>{source.author && <small>{source.author}</small>}</button></th>
            <td>{source.cites || <span className="desk-flag" title="Research from this source, but the text never cites it">Not cited</span>}</td>
            <td>{pageList(source.pages)}</td>
            <td>{source.chapters.join(', ')}</td>
            <td>{source.notes || <span className="desk-none">—</span>}</td>
          </tr>)}</tbody>
        </table> : <p className="desk-empty">No source cards are cited yet. Add one with New Source… and cite it with @.</p>}
      </>}
    </div>}
  </section>;
}
