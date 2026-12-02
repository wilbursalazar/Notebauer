import React, { useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { ChromeMenu, SECTION_TYPE, SectionStack } from './app-layout.jsx';

const rowKey = (section, card) => JSON.stringify([section.key, card.id]);
const uniqueCards = groups => {
  const ids = new Set();
  return groups.flatMap(group => group.cards.filter(card => !ids.has(card.id) && ids.add(card.id)));
};

export function ManuscriptEditorRow({ hidden, children }) {
  return <div className="exposition-editor-row" hidden={hidden}>{children}</div>;
}

export function ManuscriptResearch({ sections, active, allCards, cardsFor, foldersFor, groupsFor, folded, setFolded, reveal, showColors,
  select, open, insert, cite, add, addGroup, remove, unlink, unlinkGroup, makeSection, context, place, moveSection,
  printCards, printChosenRef, makeBoard, moveCard, moveTargets, busy, onPointerEnter, onPointerLeave }) {
  const list = useRef(null);
  const [appendTarget, setAppendTarget] = useState(false);
  const [chosen, setChosen] = useState(() => new Set());
  const research = sections.map(section => ({ section, title: section.title, cards: cardsFor(section.key) }));
  const selected = research.map(group => ({ ...group, cards: group.cards.filter(card => chosen.has(rowKey(group.section, card))) }));
  const allResearchCards = uniqueCards(research);
  const selectedCards = uniqueCards(selected);
  function printChosen() {
    if (busy || !printCards || !selectedCards.length) return false;
    printCards(selectedCards);
    return true;
  }
  useImperativeHandle(printChosenRef, () => printChosen);
  const allFolded = sections.length > 0 && sections.every(section => folded.has(section.key));
  useLayoutEffect(() => {
    if (!reveal) return;
    const viewport = list.current;
    const stack = [...viewport.children].find(node => node.dataset.section === reveal.key);
    if (!stack) return;
    viewport.scrollTop += stack.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
    if (reveal.focusHeading) stack.querySelector('.chrome-stack-header h3 button')?.focus({ preventScroll: true });
  }, [reveal]);
  function chooseAll() {
    setChosen(new Set(research.flatMap(group => group.cards.map(card => rowKey(group.section, card)))));
  }
  function chooseCard(event, section, card) {
    event.currentTarget.focus({ preventScroll: true });
    const key = rowKey(section, card);
    const toggle = event.metaKey || (event.ctrlKey && !/Mac/i.test(navigator.platform));
    setChosen(previous => {
      if (!toggle && !event.shiftKey) return new Set([key]);
      const next = new Set(previous);
      if (toggle && next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }
  const paneActions = [
    ...(printCards && allResearchCards.length ? [{ label: `Print All Research Cards (${allResearchCards.length})`, run: () => printCards(allResearchCards) }] : []),
    ...(printCards && selectedCards.length ? [{ label: selectedCards.length === 1 ? 'Print Chosen Card' : `Print ${selectedCards.length} Chosen Cards`,
      run: () => printCards(selectedCards) }] : []),
    ...(makeBoard && allResearchCards.length ? [{
      label: selectedCards.length === 1 ? 'Make a Board from the Chosen Card' : selectedCards.length
        ? `Make a Board from ${selectedCards.length} Chosen Cards` : 'Make a Board from These Cards',
      run: () => makeBoard(selectedCards.length ? selected : research),
    }] : []),
    ...(allResearchCards.length ? [{ label: 'Choose All Cards', run: chooseAll }] : []),
  ];
  function onKeyDown(event) {
    if (busy || event.defaultPrevented || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
    const key = event.key.toLowerCase();
    if (key === 'a') chooseAll();
    else if (key !== 'p' || !printChosen()) return;
    event.preventDefault();
    event.stopPropagation();
  }
  return <aside id="exposition-research" className="exposition-research" aria-label="Research" tabIndex={0}
    onPointerEnter={onPointerEnter} onPointerLeave={onPointerLeave} onKeyDown={onKeyDown}
    onPointerDown={event => {
      if (!event.target.closest('button, a, input, [role="menu"]')) event.currentTarget.focus({ preventScroll: true });
    }}
    onContextMenu={event => {
      if (!event.defaultPrevented && paneActions.length) context?.(event, paneActions.map(item => [item.label, item.run]));
    }}>
    <header>
      <h2>Research</h2>
      <button type="button" disabled={!sections.length} onClick={() => setFolded(allFolded ? new Set() : new Set(sections.map(section => section.key)))}>
        {allFolded ? 'Open All' : 'Fold All'}
      </button>
      <ChromeMenu label="Research actions" icon="more" bare disabled={busy || !paneActions.length} items={paneActions} />
    </header>
    <div className="exposition-stacks" ref={list}>
      {!sections.length && <p className="research-empty">Add a heading to start a section and collect its research.</p>}
      {research.map(({ section, cards }) => <SectionStack key={section.key} section={section} cards={cards} showColors={showColors}
        folders={foldersFor(section.key)} unlink={folder => unlink(section.key, folder)}
        groups={groupsFor(section.key)} unlinkGroup={group => unlinkGroup(section.key, group)}
        addGroup={addGroup && (() => addGroup(section.key))} context={context} makeSection={makeSection}
        chooseCard={(event, card) => chooseCard(event, section, card)} isChosen={card => chosen.has(rowKey(section, card))}
        printSelection={printCards && (card => {
          const cards = chosen.has(rowKey(section, card)) ? selectedCards : [card];
          return [cards.length > 1 ? `Print ${cards.length} Cards` : 'Print Card', () => printCards(cards)];
        })}
        moveTargets={moveCard ? moveTargets.filter(target => target.key !== section.key) : []}
        moveCard={moveCard && ((card, target) => moveCard(card, section.key, target))}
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
