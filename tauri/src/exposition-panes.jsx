import React, { useLayoutEffect, useRef, useState } from 'react';
import { ChromeIcon, SECTION_TYPE, SectionStack } from './app-layout.jsx';
import { readResearchDrag, researchDragEffect } from './library-file-ops.js';

const outlineWidthKey = 'exposition-outline-width';
const defaultOutlineWidth = 210;
const minOutlineWidth = 150;
const maxOutlineWidth = 420;
const clampOutlineWidth = width => Math.min(maxOutlineWidth, Math.max(minOutlineWidth, width));

export function ManuscriptEditorRow({ hidden, outline, children }) {
  const [width, setWidth] = useState(() =>
    clampOutlineWidth(Number(localStorage.getItem(outlineWidthKey)) || defaultOutlineWidth));
  return <div className="exposition-editor-row" hidden={hidden}
    data-outline-pinned={outline?.pinned || undefined} style={{ '--outline-width': width + 'px' }}>
    {outline && <ManuscriptOutline {...outline} width={width} setWidth={setWidth} />}
    {children}
  </div>;
}

function ManuscriptOutline({ sections, active, pinned, togglePin, select, place, moveSection, width, setWidth }) {
  const drag = useRef(null);
  const edge = useRef(null);
  const [hovered, setHovered] = useState(false);
  const [opened, setOpened] = useState(false);
  const [target, setTarget] = useState(null);
  const peek = hovered || opened;
  const pinLabel = pinned ? 'Show the outline on hover' : 'Keep the outline visible';
  function resize(value) {
    const next = clampOutlineWidth(value);
    setWidth(next);
    localStorage.setItem(outlineWidthKey, String(next));
  }
  function dropHandlers(section) {
    return {
      onDragOver(event) {
        const reorder = moveSection && event.dataTransfer.types.includes(SECTION_TYPE);
        const effect = reorder ? 'move' : section && place && researchDragEffect(event.dataTransfer, event.altKey);
        if (!effect) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = effect;
        setTarget(section?.key ?? '');
      },
      onDragLeave(event) {
        if (!event.currentTarget.contains(event.relatedTarget)) setTarget(null);
      },
      onDrop(event) {
        setTarget(null);
        const key = event.dataTransfer.getData(SECTION_TYPE);
        if (key && moveSection) {
          event.preventDefault();
          if (key !== section?.key) moveSection(key, section?.key ?? null);
        } else if (section && place) {
          const effect = researchDragEffect(event.dataTransfer, event.altKey);
          if (!effect) return;
          event.preventDefault();
          place(section.key, readResearchDrag(event.dataTransfer), null, effect === 'move');
        }
      },
    };
  }
  const panel = <nav id="exposition-outline" className="exposition-outline" aria-label="Manuscript outline">
    <header><h2>Outline</h2>
      <button type="button" aria-label={pinLabel} title={pinLabel} onClick={() => {
        setOpened(false);
        setHovered(false);
        togglePin();
      }}><ChromeIcon name={pinned ? 'pinFill' : 'pin'} size={13} /></button>
    </header>
    <div className="exposition-outline-items">
      {sections.length === 0 && <p className="research-empty">Add a heading to start the manuscript outline.</p>}
      {sections.map(section => <button type="button" key={section.key} data-section={section.key}
        className="exposition-outline-item" data-drop={target === section.key || undefined}
        aria-current={section.key === active ? 'location' : undefined} style={{ '--section-indent': Math.min(4, section.level - 1) * 14 + 'px' }}
        draggable={Boolean(moveSection)} onDragStart={moveSection ? event => {
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData(SECTION_TYPE, section.key);
        } : undefined} onClick={() => { select(section); setOpened(false); }} {...dropHandlers(section)}>
        <span>{section.title}</span>
      </button>)}
      {moveSection && sections.length > 1 && <div aria-hidden="true" className="exposition-outline-end"
        data-drop={target === '' || undefined} {...dropHandlers(null)} />}
    </div>
  </nav>;
  if (!pinned) return <div className="exposition-outline-overlay"
    onPointerEnter={event => { if (event.pointerType !== 'touch') setHovered(true); }}
    onPointerLeave={() => setHovered(false)}
    onDragOver={() => setHovered(true)}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setHovered(false); }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpened(false); }}
    onKeyDown={event => {
      if (event.key !== 'Escape' || !peek) return;
      event.preventDefault();
      event.stopPropagation();
      setHovered(false);
      setOpened(false);
      edge.current.focus();
    }}>
    <button type="button" className="exposition-outline-edge" ref={edge}
      aria-label="Peek at manuscript outline" aria-expanded={peek} aria-controls={peek ? 'exposition-outline' : undefined}
      onClick={() => setOpened(value => !value)} />
    {peek && panel}
  </div>;
  return <>
    {panel}
    <div className="exposition-outline-divider" role="separator" tabIndex={0} aria-label="Resize manuscript outline"
      aria-orientation="vertical" aria-controls="exposition-outline" aria-valuemin={minOutlineWidth}
      aria-valuemax={maxOutlineWidth} aria-valuenow={width}
      onPointerDown={event => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { id: event.pointerId, x: event.clientX, width };
      }} onPointerMove={event => {
        if (drag.current?.id === event.pointerId) resize(drag.current.width + event.clientX - drag.current.x);
      }} onLostPointerCapture={() => { drag.current = null; }} onDoubleClick={() => resize(defaultOutlineWidth)}
      onKeyDown={event => {
        if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
        event.preventDefault();
        resize(width + (event.key === 'ArrowRight' ? 10 : -10));
      }} />
  </>;
}

export function ManuscriptChapterTabs({ sections, current, select }) {
  const chapters = sections.filter(section => section.level === 1);
  if (chapters.length < 2) return null;
  const active = chapters.findLast(chapter => chapter.line <= (current?.line ?? 0)) ?? chapters[0];
  return <nav className="exposition-chapters" aria-label="Manuscript chapters">
    {chapters.map(chapter => <button key={chapter.key} type="button" onClick={() => select(chapter)}
      aria-current={chapter.key === active.key ? 'location' : undefined}>{chapter.title}</button>)}
  </nav>;
}

export function ManuscriptResearch({ sections, active, allCards, cardsFor, foldersFor, groupsFor, folded, setFolded, reveal, showColors,
  select, open, insert, cite, add, addGroup, remove, unlink, unlinkGroup, makeSection, context, place, moveSection, onPointerEnter, onPointerLeave }) {
  const list = useRef(null);
  const [appendTarget, setAppendTarget] = useState(false);
  const allFolded = sections.length > 0 && sections.every(section => folded.has(section.key));
  useLayoutEffect(() => {
    if (!reveal) return;
    const viewport = list.current;
    const stack = [...viewport.children].find(node => node.dataset.section === reveal.key);
    if (stack) viewport.scrollTop += stack.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
  }, [reveal]);
  return <aside id="exposition-research" className="exposition-research" aria-label="Research" onPointerEnter={onPointerEnter} onPointerLeave={onPointerLeave}>
    <header>
      <h2>Research</h2>
      <button type="button" disabled={!sections.length} onClick={() => setFolded(allFolded ? new Set() : new Set(sections.map(section => section.key)))}>
        {allFolded ? 'Open All' : 'Fold All'}
      </button>
    </header>
    <div className="exposition-stacks" ref={list}>
      {!sections.length && <p className="research-empty">Add a heading to start a section and collect its research.</p>}
      {sections.map(section => <SectionStack key={section.key} section={section} cards={cardsFor(section.key)} showColors={showColors}
        folders={foldersFor(section.key)} unlink={folder => unlink(section.key, folder)}
        groups={groupsFor(section.key)} unlinkGroup={group => unlinkGroup(section.key, group)}
        addGroup={addGroup && (() => addGroup(section.key))} context={context} makeSection={makeSection}
        allCards={allCards} current={active === section.key} collapsed={folded.has(section.key)}
        toggle={() => setFolded(previous => {
          const next = new Set(previous);
          if (!next.delete(section.key)) next.add(section.key);
          return next;
        })}
        jump={() => select(section)} open={open} insert={insert} cite={cite} add={add && (() => add(section.key))}
        remove={entry => remove(section.key, entry)} moveSection={moveSection}
        place={place && ((payload, before, move) => place(section.key, payload, before, move))} />)}
      {moveSection && sections.length > 1 && <div className={appendTarget ? 'research-drop-end drop-active' : 'research-drop-end'}
        aria-hidden="true" onDragOver={event => {
          if (!event.dataTransfer.types.includes(SECTION_TYPE)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          setAppendTarget(true);
        }} onDragLeave={() => setAppendTarget(false)} onDrop={event => {
          const key = event.dataTransfer.getData(SECTION_TYPE);
          setAppendTarget(false);
          if (!key) return;
          event.preventDefault();
          moveSection(key, null);
        }} />}
    </div>
  </aside>;
}
