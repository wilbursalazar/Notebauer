// Word goals on iPhone and iPad, as on the Mac: the document's and its sections' goals live in its front matter
// (../desktop/word-goals.js); the daily target and today's count stay on this device.
import React, { useEffect, useMemo, useState } from 'react';
import { manuscriptOutline } from '../desktop/app-layout.js';
import { formatWords, manuscriptWords, readGoals, sectionWordCounts, trackToday, withManuscriptGoal, withSectionGoal } from '../desktop/word-goals.js';
import { Sheet } from './parts.jsx';

const dailyKey = vault => `daily-word-goal:${vault}`;
export const dailyGoal = vault => Number(localStorage.getItem(dailyKey(vault))) || null;

/** Notes how long a document is now; returns the words added today across all of them. */
export function countToday(vault, id, words) {
  const key = `words-today:${vault}`;
  let stored = null;
  try { stored = JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { /* start over */ }
  const { store, today } = trackToday(stored, new Date().toLocaleDateString('en-CA'), id, words);
  localStorage.setItem(key, JSON.stringify(store));
  return today;
}

/** `text`: null until the document is read, so an unread one never counts as empty. */
export function useWritingStats(vault, id, text) {
  const stats = useMemo(() => {
    if (text == null) return null;
    const sections = manuscriptOutline(text);
    return { words: manuscriptWords(text), sections, counts: sectionWordCounts(text, sections), goals: readGoals(text) };
  }, [text]);
  const [today, setToday] = useState(0);
  useEffect(() => { if (stats && vault && id) setToday(countToday(vault, id, stats.words)); }, [stats, vault, id]);
  return stats && { ...stats, today };
}

/** The new text once the sheet's numbers are in; only what was changed is touched. */
export function applyGoals(text, { whole, sections }) {
  const now = readGoals(text);
  let next = (now.manuscript ?? 0) === whole ? text : withManuscriptGoal(text, whole);
  for (const [title, goal] of Object.entries(sections)) if ((now.sections[title] ?? 0) !== goal) next = withSectionGoal(next, title, goal);
  return next;
}

export function WordCount({ stats, vault, open }) {
  const daily = dailyGoal(vault), whole = stats.goals.manuscript;
  return <button type="button" className="m-word-count" aria-haspopup="dialog" onClick={open}>
    {whole ? `${formatWords(stats.words)} / ${formatWords(whole)}${daily ? '' : ' words'}` : `${formatWords(stats.words)} ${stats.words === 1 ? 'word' : 'words'}`}
    {daily ? ` · ${formatWords(stats.today)} / ${formatWords(daily)} today` : stats.today ? ` · ${formatWords(stats.today)} today` : ''}
  </button>;
}

function Goal({ label, detail, level = 0, value, change }) {
  return <li><label className="m-row-static" style={level ? { paddingLeft: 14 + level * 14 } : undefined}>
    <span className="m-goal-name">{label}{detail && <small>{detail}</small>}</span>
    <input className="m-goal" inputMode="numeric" placeholder="No goal" aria-label={`${label} word goal`} value={value}
      onChange={event => change(event.target.value.replace(/\D/g, '').slice(0, 7))} /></label></li>;
}

/** Closing it keeps what was typed; an empty box removes that goal. */
export function GoalsSheet({ stats, vault, chapter, change, close }) {
  const [whole, setWhole] = useState(String(stats.goals.manuscript ?? ''));
  const [daily, setDaily] = useState(String(dailyGoal(vault) ?? ''));
  const [sections, setSections] = useState(() => Object.fromEntries(stats.sections.map(({ title }) => [title, String(stats.goals.sections[title] ?? '')])));
  const words = count => `${formatWords(count)} ${count === 1 ? 'word' : 'words'}`;
  const done = () => {
    if (Number(daily) > 0) localStorage.setItem(dailyKey(vault), String(Number(daily))); else localStorage.removeItem(dailyKey(vault));
    change(text => applyGoals(text, { whole: Number(whole), sections: Object.fromEntries(Object.entries(sections).map(([title, goal]) => [title, Number(goal)])) }));
    close();
  };
  const top = Math.min(...stats.sections.map(section => section.level));
  return <Sheet title="Writing Goals" close={done}>
    <ul className="m-list m-inset">
      <Goal label={chapter ? 'This chapter' : 'This document'} detail={words(stats.words)} value={whole} change={setWhole} />
      <Goal label="Each day" detail={`${words(stats.today)} today`} value={daily} change={setDaily} />
    </ul>
    <p className="m-footnote">The daily goal counts words added in all your documents on this device.</p>
    {stats.sections.length > 0 && <><h2 className="m-section">Sections</h2>
      <ul className="m-list m-inset">{stats.sections.map(section => <Goal key={section.key} label={section.title} level={section.level - top}
        detail={words(stats.counts.get(section.key) ?? 0)} value={sections[section.title]}
        change={goal => setSections(all => ({ ...all, [section.title]: goal }))} />)}</ul></>}
  </Sheet>;
}
