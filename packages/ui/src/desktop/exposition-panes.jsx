import { passagesIn } from './quote-card.js';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { invoke } from './backend.js';
import { ChromeIcon, ChromeMenu, SECTION_TYPE, SectionStack } from './app-layout.jsx';
import { PopupMenu } from './card-library.jsx';
import { shouldCollapse, startPaneDrag } from './pane-drag.js';
import { readResearchDrag, researchDragEffect } from './library-file-ops.js';
import { researchCardText } from './manuscript-insertion.js';
import { syncLinkedFolders, unlinkFolder } from './board-folders.js';
import { changeStackMembership, detachCard, manuscriptSectionReference, manuscriptSections, moveCardsBetweenPiles, pileCards, pileCardsById,
  researchBoardFromGroups, syncManuscriptBoard, syncResearchGroups } from './exposition-stacks.js';
import ResearchPicker from './research-picker.jsx';

export async function saveResearchBoard(vaultKey, manuscript, groups) {
  const title = manuscript.id?.split('/').at(-1).replace(/\.md$/i, '') ?? manuscript.title;
  const board = researchBoardFromGroups(title, groups);
  if (!board.pins.length) return null;
  for (let attempt = 0; ; attempt++) {
    const snapshot = await invoke('read_boards', { vaultKey });
    try {
      await invoke('write_boards', { vaultKey, boards: [...snapshot.boards, board], revision: snapshot.revision });
      return board;
    } catch (error) {
      if (attempt || !String(error).includes('Boards changed on disk')) throw error;
    }
  }
}

export async function updateManuscriptResearch({ vaultKey, manuscript, cards, isCurrent, change, createEmpty }) {
  const sections = manuscriptSections(manuscript.raw);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const snapshot = await invoke('read_boards', { vaultKey });
      if (!isCurrent()) return null;
      if (!change && !createEmpty && !sections.length && !snapshot.boards.some(board => board.manuscript === manuscript.id)) return null;
      const synced = syncManuscriptBoard(snapshot.boards, manuscript.id, manuscript.title, sections);
      syncLinkedFolders(synced.boards.find(board => board.id === synced.boardId), cards);
      const boards = change ? change(synced, snapshot.folders) : synced.boards;
      syncResearchGroups(boards, boards.find(board => board.id === synced.boardId), cards);
      if (JSON.stringify(boards) !== JSON.stringify(snapshot.boards)) {
        await invoke('write_boards', { vaultKey, boards, revision: snapshot.revision });
        window.dispatchEvent(new Event('notebauer-boards-changed'));
      }
      return isCurrent() ? { boards, boardId: synced.boardId, piles: synced.piles } : null;
    } catch (error) {
      if (!isCurrent()) return null;
      if (attempt) throw error;
    }
  }
  return null;
}

const rowKey = (section, card) => JSON.stringify([section.key, card.id]);
const uniqueCards = groups => {
  const ids = new Set();
  return groups.flatMap(group => group.cards.filter(card => !ids.has(card.id) && ids.add(card.id)));
};

const outlineDefaultWidth = 210;
const constrainOutlineWidth = width => Math.max(150, Math.min(420, width));

export function ManuscriptEditorRow({ hidden, outline, children }) {
  const [width, setWidth] = useState(() => constrainOutlineWidth(Number(localStorage.getItem('exposition-outline-width')) || outlineDefaultWidth));
  const [pinned, setPinned] = useState(() => localStorage.getItem('exposition-outline-hover') !== 'true');
  const [peek, setPeek] = useState(false);
  function resize(next, save = true) {
    const width = constrainOutlineWidth(next);
    setWidth(width);
    if (save) localStorage.setItem('exposition-outline-width', String(width));
  }
  function tuckAway() {
    localStorage.setItem('exposition-outline-hover', 'true');
    setPinned(false);
    setPeek(false);
  }
  return <div className="exposition-editor-row" hidden={hidden} data-outline={outline ? (pinned ? 'pinned' : 'hover') : undefined}
    data-outline-peek={outline && peek || undefined} style={{ '--outline-width': width + 'px' }}
    onBlur={event => {
      if (peek && !event.relatedTarget?.closest?.('.manuscript-outline, .manuscript-outline-edge')) setPeek(false);
    }}>
    {outline && <>
      {!pinned && <button type="button" className="manuscript-outline-edge" aria-label="Show outline on the left"
        onPointerEnter={() => setPeek(true)} onFocus={() => setPeek(true)} onClick={() => setPeek(true)} />}
      <ManuscriptOutlinePane {...outline} pinned={pinned} togglePinned={() => {
        localStorage.setItem('exposition-outline-hover', String(pinned));
        setPinned(!pinned);
        setPeek(false);
      }} endPeek={event => {
        if (!pinned && !event.currentTarget.contains(document.activeElement)) setPeek(false);
      }} />
      {pinned && <div className="manuscript-outline-divider" role="separator" tabIndex={0} aria-label="Resize outline"
        aria-orientation="vertical" aria-valuenow={width} aria-valuemin={150} aria-valuemax={420}
        onDoubleClick={() => resize(outlineDefaultWidth)}
        onKeyDown={event => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          resize(width + (event.key === 'ArrowRight' ? 10 : -10));
        }} title="Drag to resize · drag far left to tuck the outline away"
        onPointerDown={event => {
          if (event.button !== 0) return;
          event.preventDefault();
          const from = width, pane = event.currentTarget.previousElementSibling;
          let closing = false;
          startPaneDrag(event, {
            onMove: delta => {
              resize(from + delta, false);
              closing = shouldCollapse(from + delta, 150, 60);
              pane?.toggleAttribute('data-collapsing', closing);
            },
            onEnd: (delta, canceled) => {
              pane?.removeAttribute('data-collapsing');
              if (closing && !canceled) { resize(from); tuckAway(); }
              else resize(from + delta);
            },
          });
        }} />}
    </>}
    {children}
  </div>;
}

export function ManuscriptOutlinePane({ sections, current, select, moveSection, place, pinned, togglePinned, endPeek, inSidebar = false }) {
  const [target, setTarget] = useState(null);
  const dropTarget = (section, key) => ({
    'data-drop-target': target === key || undefined,
    onDragOver(event) {
      const sectionDrag = moveSection && event.dataTransfer.types.includes(SECTION_TYPE);
      const effect = sectionDrag ? 'move' : section && place && researchDragEffect(event.dataTransfer, false);
      if (!effect) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = effect;
      setTarget(key);
    },
    onDragLeave() { setTarget(value => value === key ? null : value); },
    onDrop(event) {
      setTarget(null);
      const from = moveSection && event.dataTransfer.getData(SECTION_TYPE);
      if (from) {
        event.preventDefault();
        if (from !== section?.key) moveSection(from, section?.key ?? null);
      } else if (section && place) {
        const effect = researchDragEffect(event.dataTransfer, false);
        if (!effect) return;
        event.preventDefault();
        place(section.key, readResearchDrag(event.dataTransfer));
      }
    },
  });
  return <nav className="manuscript-outline" aria-label="Outline" onPointerLeave={endPeek}>
    <header><h2>Outline</h2>{inSidebar
      ? <button type="button" aria-label="Hide outline" title="Hide outline" onClick={togglePinned}><ChromeIcon name="sidebarLeft" size={12} /></button>
      : <button type="button" aria-label={pinned ? 'Show the outline on hover' : 'Keep the outline visible'}
      aria-pressed={pinned} onClick={togglePinned}><ChromeIcon name="sidebarLeft" size={12} /></button>}</header>
    {!sections.length && <p>Add a heading to start the outline.</p>}
    {sections.map(section => <button type="button" className="manuscript-outline-section" key={section.key}
      aria-current={section.key === current?.key ? 'location' : undefined} style={{ '--section-depth': section.level - 1 }}
      draggable={Boolean(moveSection)} onClick={() => select(section)}
      onDragStart={moveSection ? event => {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData(SECTION_TYPE, section.key);
      } : undefined} onDragEnd={() => setTarget(null)} {...dropTarget(section, section.key)}>{section.title}</button>)}
    {moveSection && sections.length > 1 && <div className="manuscript-outline-end" aria-hidden="true" {...dropTarget(null, '')} />}
  </nav>;
}

export function ManuscriptChapterTabs({ sections, current, select, jump, folds, toggle, expand }) {
  const chapters = sections.filter(section => section.level === 1);
  if (!current) return null;
  const index = sections.indexOf(current);
  const next = sections.find(section => section.line > current.line && section.level <= current.level);
  const folded = new Set(folds);
  const active = chapters.findLast(chapter => chapter.line <= (current?.line ?? 1)) ?? chapters[0];
  return <nav className="manuscript-chapter-tabs" aria-label="Exposition chapters">
    <div className="section-nav">
      <select aria-label="Go to section" value={index} onChange={event => jump(sections[event.target.selectedIndex])}>
        {sections.map((section, i) => <option key={section.key} value={i}>
          {' '.repeat(section.level - 1)}{folded.has(section.line) ? '▸ ' : ''}{section.title}
        </option>)}
      </select>
      <button title="Previous section" disabled={!index} onClick={() => jump(sections[index - 1])}>↑</button>
      <button className="next-section" title="Next section" disabled={index === sections.length - 1} onClick={() => jump(sections[index + 1])}>↓</button>
      <button className="toggle-fold" disabled={next?.line === current.line + 1} onClick={() => toggle(current.line, next?.line)}>
        {folded.has(current.line) ? 'Expand' : 'Fold'}
      </button>
      {!!folds.length && <button onClick={expand}>Expand all</button>}
    </div>
    {chapters.length > 1 && chapters.map(chapter => <button type="button" key={chapter.key}
      aria-current={chapter === active ? 'location' : undefined} onClick={() => select(chapter)}>{chapter.title}</button>)}
  </nav>;
}

export function DetachedManuscriptResearch({ cardText, manuscript, text, sections, current, reveal, allCards, vaultKey, boardRevision, showColors,
  select, open, insert, cite, edit, place, moveSection, printCards, makeBoard, busy, onMove, onError }) {
  const [boards, setBoards] = useState([]);
  const [folded, setFolded] = useState(() => new Set());
  const [picker, setPicker] = useState(null);
  const [menu, setMenu] = useState(null);
  const cards = useMemo(() => allCards.filter(card => !card.manuscript), [allCards]);
  const byId = useMemo(() => new Map(cards.map(card => [card.id, card])), [cards]);
  const savedSections = useMemo(() => text ? manuscriptSections(text.toString()) : [], [text]);
  useEffect(() => {
    let live = true;
    invoke('read_boards', { vaultKey })
      .then(result => { if (live) setBoards(result.boards); })
      .catch(error => { if (live) onError(String(error)); });
    return () => { live = false; };
  }, [vaultKey, boardRevision, onError]);
  useEffect(() => {
    if (reveal) setFolded(previous => {
      if (!previous.has(reveal.key)) return previous;
      const next = new Set(previous);
      next.delete(reveal.key);
      return next;
    });
  }, [reveal]);
  const stacks = useMemo(() => {
    if (!boards.some(board => board.manuscript === manuscript.id)) return null;
    const synced = syncManuscriptBoard(boards, manuscript.id, manuscript.title, savedSections);
    const board = synced.boards.find(item => item.id === synced.boardId);
    syncLinkedFolders(board, cards);
    syncResearchGroups(synced.boards, board, cards);
    return { ...synced, board };
  }, [boards, cards, manuscript.id, manuscript.title, savedSections]);
  const pileFor = key => stacks?.board.piles.find(pile => pile.id === stacks.piles[key]);
  const cardsByPile = useMemo(() => pileCardsById(stacks?.board, cards), [stacks, cards]);
  const cardsFor = useCallback(key => cardsByPile.get(stacks?.piles[key]) ?? [], [cardsByPile, stacks]);
  function describeSection(key) {
    return manuscriptSectionReference(savedSections, key);
  }
  function editStack(key, change) {
    const section = describeSection(key);
    if (section) void edit(section, change).catch(error => onError(String(error)));
  }
  function mutatePile(key, mutate) {
    editStack(key, ({ boards, boardId }, pileId) => {
      const board = boards.find(item => item.id === boardId);
      mutate(board, board.piles.find(item => item.id === pileId));
      return boards;
    });
  }
  async function moveCard(card, from, to) {
    const source = stacks?.piles[from];
    const target = stacks?.piles[to.key];
    const section = describeSection(to.key);
    if (!source || !target || source === target || !section) return;
    try {
      const savedKey = await edit(section, ({ boards, boardId, piles }, pileId) => {
        if (boardId !== stacks.boardId || source !== piles[from] || target !== pileId ||
            !pileCards(boards, boardId, source, cards).some(entry => entry.id === card.id)) {
          throw new Error('The research stacks have changed. Open Move to Section again.');
        }
        return moveCardsBetweenPiles(boards, boardId, source, target, [card]);
      });
      onMove(savedKey, card.title);
    } catch (error) {
      onError(String(error));
    }
  }
  function showMenu(event, items) {
    if (busy) return;
    event.preventDefault();
    const trigger = event.currentTarget;
    const bounds = trigger.getBoundingClientRect();
    setMenu({ trigger, x: event.clientX || bounds.left, y: event.clientY || bounds.bottom,
      items: items.map(item => Array.isArray(item) ? { label: item[0], run: item[1] } : item),
    });
  }
  return <>
    <ManuscriptResearch cardText={cardText} sections={sections} active={current?.key} allCards={allCards} showColors={showColors} vaultKey={vaultKey} manuscriptPath={manuscript.id}
      folded={folded} setFolded={setFolded} reveal={reveal} busy={busy} select={select} open={open} insert={insert} cite={cite}
      printCards={printCards} makeBoard={makeBoard} context={showMenu}
      moveCard={stacks && !busy ? moveCard : null}
      moveTargets={stacks ? sections.filter(section => Object.hasOwn(stacks.piles, section.key)) : []}
      cardsFor={cardsFor} foldersFor={key => pileFor(key)?.folders ?? []} groupsFor={key => pileFor(key)?.boardGroups ?? []}
      add={!busy ? key => setPicker(describeSection(key)) : null} place={!busy ? place : null} moveSection={moveSection}
      remove={(key, card) => editStack(key, ({ boards, boardId }, pileId) => detachCard(boards, boardId, pileId, card))}
      unlink={(key, folder) => mutatePile(key, (board, pile) => {
        if (pile.folders?.includes(folder)) unlinkFolder(board, pile, folder);
      })}
      unlinkGroup={(key, group) => mutatePile(key, (_board, pile) => {
        pile.boardGroups = (pile.boardGroups ?? []).filter(link => link.board !== group.board || link.id !== group.id);
      })} />
    {menu && <PopupMenu x={menu.x} y={menu.y} items={menu.items} close={focus => {
      if (focus) menu.trigger.focus();
      setMenu(null);
    }} />}
    {picker && <ResearchPicker title={picker.title} cards={cards} byId={byId} boards={boards}
      destination={stacks ? { boardId: stacks.boardId, pileId: stacks.piles[picker.key] } : null}
      members={cardsFor(picker.key)} close={() => setPicker(null)} save={(add, remove) => {
        const additions = add.map(id => byId.get(id));
        if (additions.some(card => !card)) throw new Error('A selected card is no longer available. Reopen the picker.');
        return edit(picker, ({ boards, boardId }, pileId) => changeStackMembership(boards, boardId, pileId, additions,
          remove.map(id => byId.get(id)).filter(Boolean)));
      }} />}
  </>;
}

export function ManuscriptResearch({ cardText = 'full', sections, active, allCards, cardsFor, foldersFor, groupsFor, folded, setFolded, reveal, showColors, vaultKey, vaultSession, manuscriptPath,
  select, open, insert, cite, add, addGroup, remove, unlink, unlinkGroup, makeSection, context, place, moveSection,
  paneMenu = [], printCards, makeBoard, moveCard, moveTargets, busy, onPointerEnter, onPointerLeave, progressFor = null, setGoalFor = null, writing = '', showInWriting = null }) {
  const list = useRef(null);
  const [appendTarget, setAppendTarget] = useState(false);
  const [backgroundTarget, setBackgroundTarget] = useState(false);
  const [chosen, setChosen] = useState(() => new Set());
  const research = useMemo(() => sections.map(section => ({ section, title: section.title, cards: cardsFor(section.key) })),
    [sections, cardsFor]);
  const selected = research.map(group => ({ ...group, cards: group.cards.filter(card => chosen.has(rowKey(group.section, card))) }));
  const allResearchCards = uniqueCards(research);
  const selectedCards = uniqueCards(selected);
  const visible = uniqueCards(research.filter(group => !folded.has(group.section.key)));
  const request = JSON.stringify(visible.map(card => [card.id, card.modified_at]));
  const [passages, setPassages] = useState(null);
  useEffect(() => {
    const ids = JSON.parse(request).map(([id]) => id);
    if (!vaultKey || !ids.length) return;
    let current = true;
    invoke('read_research_texts', { vaultKey, ids }).then(texts => {
      if (current) setPassages({ vaultKey, vaultSession, text: new Map(Object.entries(texts).map(
        ([id, raw]) => [id, researchCardText(raw)])), raw: new Map(Object.entries(texts)) });
    }).catch(() => {});
    return () => { current = false; };
  }, [vaultKey, vaultSession, request]);
  const textFor = passages?.vaultKey === vaultKey && passages?.vaultSession === vaultSession
    ? id => passages.text.get(id) : undefined;
  // Which of the cards are already in the writing, and where: what is left stands out.
  const used = useMemo(() => {
    const place = passagesIn(writing);
    return new Map([...passages?.raw ?? []].map(([id, raw]) => [id, place(raw)]).filter(([, at]) => at >= 0));
  }, [passages, writing]);
  const [hideUsed, setHideUsed] = useState(() => localStorage.getItem('research-hide-used') === 'true');
  const toggleUsed = () => { localStorage.setItem('research-hide-used', String(!hideUsed)); setHideUsed(!hideUsed); };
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
      label: selectedCards.length === 1 ? 'Make a Map from the Chosen Card' : selectedCards.length
        ? `Make a Map from ${selectedCards.length} Chosen Cards` : 'Make a Map from These Cards',
      run: () => makeBoard(selectedCards.length ? selected : research),
    }] : []),
    ...(allResearchCards.length ? [{ label: 'Choose All Cards', run: chooseAll }, { label: 'Hide Used Cards', checked: hideUsed, run: toggleUsed }] : []),
  ];
  function onKeyDown(event) {
    if (busy || event.defaultPrevented || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
    const key = event.key.toLowerCase();
    if (key === 'a') chooseAll();
    else if (key === 'p' && printCards && selectedCards.length) printCards(selectedCards);
    else return;
    event.preventDefault();
    event.stopPropagation();
  }
  function backgroundDropEffect(event) {
    if (event.defaultPrevented || !place || !active || event.dataTransfer.types.includes(SECTION_TYPE)) return null;
    return researchDragEffect(event.dataTransfer, event.altKey);
  }
  return <aside id="exposition-research" className="exposition-research" aria-label="Research" tabIndex={0} data-card-text={cardText}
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
      <ChromeMenu label="Research actions" icon="more" bare disabled={busy || !(paneMenu.length || paneActions.length)} items={[...paneMenu, ...paneActions]} />
    </header>
    <div className="exposition-stacks" ref={list} data-drop-active={backgroundTarget || undefined}
      onDragOver={event => {
        const effect = backgroundDropEffect(event);
        setBackgroundTarget(Boolean(effect));
        if (!effect) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = effect;
      }} onDragLeave={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setBackgroundTarget(false);
      }} onDrop={event => {
        setBackgroundTarget(false);
        const effect = backgroundDropEffect(event);
        if (!effect) return;
        const payload = readResearchDrag(event.dataTransfer);
        if (!payload.ids.length && !payload.folder) return;
        event.preventDefault();
        place(active, payload, undefined, effect === 'move');
      }}>
      {!sections.length && <p className="research-empty">Add a heading to start a section and collect its research.</p>}
      {research.map(({ section, cards }) => <SectionStack key={section.key} section={section} cards={cards} showColors={showColors}
        used={used} hideUsed={hideUsed} showUsed={toggleUsed} showInWriting={showInWriting && (card => showInWriting(used.get(card.id)))}
        textFor={textFor} progress={progressFor?.(section) ?? null} setGoal={setGoalFor && (() => setGoalFor(section))}
        folders={foldersFor(section.key)} unlink={unlink && (folder => unlink(section.key, folder))}
        groups={groupsFor(section.key)} unlinkGroup={unlinkGroup && (group => unlinkGroup(section.key, group))}
        addGroup={addGroup && (() => addGroup(section.key))} context={context} makeSection={makeSection}
        chooseCard={(event, card) => chooseCard(event, section, card)} isChosen={card => chosen.has(rowKey(section, card))}
        printSelection={printCards && (card => {
          const cards = chosen.has(rowKey(section, card)) ? selectedCards : [card];
          return [cards.length > 1 ? `Print ${cards.length} Cards` : 'Print Card', () => printCards(cards)];
        })}
        moveTargets={moveCard ? moveTargets.filter(target => target.key !== section.key) : []}
        moveCard={moveCard && ((card, target) => moveCard(card, section.key, target))}
        allCards={allCards} manuscriptPath={manuscriptPath} current={active === section.key} collapsed={folded.has(section.key)}
        toggle={() => setFolded(previous => {
          const next = new Set(previous);
          if (!next.delete(section.key)) next.add(section.key);
          return next;
        })}
        jump={() => select(section)} open={open} insert={insert} cite={cite} add={add && (() => add(section.key))}
        remove={remove && (entry => remove(section.key, entry))} moveSection={moveSection}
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
