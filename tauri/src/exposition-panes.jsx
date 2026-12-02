import React, { useLayoutEffect, useRef, useState } from 'react';
import { SECTION_TYPE, SectionStack } from './app-layout.jsx';

export function ManuscriptEditorRow({ hidden, children }) {
  return <div className="exposition-editor-row" hidden={hidden}>{children}</div>;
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
