import React, { useEffect, useId, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { ARRANGEMENT_ICONS, CARD_TYPES, railHelp, sidebarButton, wordCount, wordLabel } from './app-layout.js';
import { readResearchDrag, researchDragEffect, writeCardDrag } from './library-file-ops.js';
import { cardLink } from './card-links.js';
import { Glyph } from './icons.jsx';
import './app-layout.css';

// Swift's icon rail, list header, card-type ribbon and status bar.

export function ChromeIcon({ name, size = 18 }) {
  return <Glyph name={name} size={size} className="chrome-icon" />;
}

export function IconRail({ items, current, onSelect, onRefresh, onSettings, refreshDisabled = false, navigationDisabled = false }) {
  const buttons = useRef([]);
  function onKeyDown(event) {
    const live = buttons.current.filter(button => button && !button.disabled);
    const at = live.indexOf(document.activeElement);
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!step || at < 0) return;
    event.preventDefault();
    live[(at + step + live.length) % live.length]?.focus();
  }
  return <nav className="chrome-rail" aria-label="Library" onKeyDown={onKeyDown}>
    {items.map((item, index) => {
      const selected = !item.action && item.key === current;
      return <button key={item.key} type="button" ref={node => { buttons.current[index] = node; }}
        className="chrome-rail-button" disabled={navigationDisabled} aria-current={selected ? 'true' : undefined} title={railHelp(item)}
        aria-label={item.title + (item.count != null ? `, ${item.count}` : '')} onClick={event => onSelect(item.key, event.currentTarget)}>
        <ChromeIcon name={item.icon} />
      </button>;
    })}
    <span className="chrome-rail-spacer" />
    {onRefresh && <button type="button" className="chrome-rail-button chrome-rail-small" title="Refresh Notes" aria-label="Refresh Notes"
      disabled={refreshDisabled} onClick={onRefresh} ref={node => { buttons.current[items.length] = node; }}><ChromeIcon name="refresh" /></button>}
    {onSettings && <button type="button" className="chrome-rail-button chrome-rail-small" title="Settings" aria-label="Settings"
      onClick={onSettings} ref={node => { buttons.current[items.length + 1] = node; }}><ChromeIcon name="settings" /></button>}
  </nav>;
}

/** Swift's list header: the list's icon and title, then New, Print and the Sort menu. */
export function LibraryHeader({ icon = 'cards', title, newLabel = 'New Card', onNew, onPrint, onAllCards, printDisabled = false, sort = null, tagPicker, navigation }) {
  return <div className="chrome-list-header">
    {navigation ?? <span className="chrome-list-icon"><ChromeIcon name={icon} /></span>}
    <h2 className="chrome-list-title" title={title}>{title}</h2>
    {onNew && <button type="button" className="chrome-icon-button" title={newLabel} aria-label={newLabel} onClick={onNew}><ChromeIcon name="plus" /></button>}
    {onAllCards && <button type="button" className="chrome-icon-button" title="Show All Cards" aria-label="Show All Cards" onClick={onAllCards}><ChromeIcon name="cards" size={16} /></button>}
    {tagPicker}
    {onPrint && <button type="button" className="chrome-icon-button" title="Print every card in this list" aria-label="Print every card in this list"
      disabled={printDisabled} onClick={onPrint}><ChromeIcon name="printer" /></button>}
    {sort}
  </div>;
}

/** A small menu button (Swift's borderless Menu): items are { label, run, checked, disabled } or '-'. */
export function ChromeMenu({ label, icon, items, compact = false, bare = false, iconSize = 14, trigger, disabled = false }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const entries = useRef([]);
  useEffect(() => {
    if (!open) return undefined;
    const outside = event => { if (!root.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('pointerdown', outside, true);
    requestAnimationFrame(() => entries.current.find(node => node && !node.disabled)?.focus());
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [open]);
  function onKeyDown(event) {
    if (!open) return;
    const live = entries.current.filter(node => node && !node.disabled);
    const at = live.indexOf(document.activeElement);
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); root.current?.firstElementChild?.focus(); }
    else if (live.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      live[(at + (event.key === 'ArrowDown' ? 1 : -1) + live.length) % live.length]?.focus();
    }
  }
  return <div className="chrome-menu" ref={root} onKeyDown={onKeyDown}>
    <button type="button" className={`chrome-menu-button${bare ? ' bare' : ''}`} aria-haspopup="menu" aria-expanded={open} title={label}
      aria-label={label} disabled={disabled} onClick={() => setOpen(value => !value)}>
      {trigger ?? <>{icon && <ChromeIcon name={icon} size={iconSize} />}{!compact && !bare && <span>{label}</span>}
        {!bare && <ChromeIcon name="chevron" size={10} />}</>}
    </button>
    {open && <div className="chrome-menu-list" role="menu">
      {items.map((item, index) => item === '-' ? <div key={index} className="chrome-menu-separator" role="separator" /> :
        <button key={index} type="button" role="menuitem" disabled={item.disabled} ref={node => { entries.current[index] = node; }}
          onClick={() => { setOpen(false); root.current?.firstElementChild?.focus(); item.run(); }}>
          <span className="chrome-menu-check">{item.checked ? <ChromeIcon name="check" size={12} /> : null}</span>
          {item.color && <span className="chrome-menu-swatch" data-color={item.color} />}{item.label}
        </button>)}
    </div>}
  </div>;
}

export const CARD_COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple'];

/** Swift's colour-label dot: dashed when none, filled with the label's colour otherwise. */
export function ColorDot({ color = null, onChange, disabled }) {
  return <ChromeMenu label={`Colour label: ${color ?? 'none'}`} bare disabled={disabled}
    trigger={<span className={`chrome-color-dot${color ? '' : ' none'}`} data-color={color ?? undefined} />} items={[
    ...CARD_COLORS.map(name => ({ label: name[0].toUpperCase() + name.slice(1), color: name, checked: color === name, run: () => onChange(name) })),
    '-', { label: 'No Colour', disabled: !color, run: () => onChange(null) },
  ]} />;
}

export function TagBox({ tags = [], cardTags = [], onTag, onFind, onRemove, disabled }) {
  const [text, setText] = useState('');
  const listId = useRef(`chrome-tags-${Math.random().toString(36).slice(2)}`).current;
  async function commit() {
    const tag = text.trim().replace(/^#/, '');
    if (!tag) return;
    if (cardTags.some(current => current.toLowerCase() === tag.toLowerCase()) || await onTag(tag)) setText('');
  }
  const attached = new Set(cardTags.map(tag => tag.toLowerCase()));
  return <div className="chrome-tags">
    <input className="chrome-tag-box" type="text" value={text} list={listId} placeholder={cardTags.length ? 'Add tag' : '#tag'}
      aria-label="Add tag" disabled={disabled} onChange={event => setText(event.target.value)}
      onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void commit(); } else if (event.key === 'Escape') setText(''); }} />
    <datalist id={listId}>{tags.filter(tag => !attached.has(tag.toLowerCase())).map(tag => <option key={tag} value={`#${tag}`} />)}</datalist>
    {cardTags.length > 0 && <ChromeMenu label="Card tags" disabled={disabled}
      trigger={<><span className="chrome-first-tag">#{cardTags[0]}</span>
        {cardTags.length > 1 && <span className="chrome-tag-count">+{cardTags.length - 1}</span>}<ChromeIcon name="chevron" size={11} /></>}
      items={[...cardTags.map(tag => ({ label: `Find #${tag}`, run: () => onFind(tag) })), '-',
        ...cardTags.map(tag => ({ label: `Remove #${tag}`, run: () => onRemove(tag) }))]} />}
  </div>;
}

export function ZettelControls({ number, busy, onNumber, onAutoNumber, onBranch, onContinue, children }) {
  const [entry, setEntry] = useState(number ?? '');
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const trigger = useRef(null);
  const panel = useId();
  useEffect(() => setEntry(number ?? ''), [number]);
  useEffect(() => {
    if (!open) return;
    const closeOutside = event => { if (!root.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);
  return <div className="chrome-zettel-tools" ref={root} onKeyDown={event => {
    if (!open || event.defaultPrevented || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(false);
    setEntry(number ?? '');
    trigger.current?.focus();
  }}>
    <button type="button" className="chrome-menu-button" ref={trigger} aria-expanded={open} aria-controls={panel}
      aria-label={number ? `Zettel tools for ${number}` : 'Zettel tools'} onClick={() => setOpen(value => !value)}>
      <span>{number || 'Zettel tools'}</span><ChromeIcon name="chevron" size={11} />
    </button>
    {open && <div className="chrome-zettel-panel" id={panel} role="group" aria-label="Zettel tools">
      <form onSubmit={event => {
        event.preventDefault();
        if (entry.trim() && entry.trim() !== number) void onNumber(entry.trim());
      }}>
        <input className="chrome-tag-box chrome-zettel-id" aria-label="Zettel ID" title="Edit and press Return to save"
          placeholder="Zettel ID" disabled={busy} value={entry} maxLength={100} onChange={event => setEntry(event.target.value)} />
        {entry.trim() && entry.trim() !== number && <button type="submit" className="chrome-icon-button" aria-label="Save Zettel ID" disabled={busy}>
          <ChromeIcon name="check" size={14} /></button>}
        {!number && <button type="button" className="chrome-icon-button" aria-label="Assign next Zettel ID" title="Assign next Zettel ID"
          disabled={busy} onClick={onAutoNumber}><ChromeIcon name="plus" size={14} /></button>}
      </form>
      <button type="button" className="chrome-zettel-action" disabled={busy} onClick={() => { setOpen(false); onContinue(); }}
        aria-label="Continue Zettel" title="Continue at the same level"><ChromeIcon name="continue" size={14} />Continue</button>
      <button type="button" className="chrome-zettel-action" disabled={busy} onClick={() => { setOpen(false); onBranch(); }}
        aria-label="Branch Zettel" title="Create a child Zettel"><ChromeIcon name="branch" size={14} />Branch</button>
      {children && <div className="chrome-zettel-details">{children}</div>}
    </div>}
  </div>;
}

/** Swift's card-type ribbon: Research, Zettel, Quick | Exposition, then the current card's controls. */
export function CardTypeBar({ current, exposition = false, editingReference = false, onType, onExposition, labels = true, children = null, trailing = null, titleRow = false }) {
  return <div className="chrome-ribbon">
    <div className="chrome-types" role="group" aria-label="Card type">
      {CARD_TYPES.map(type => {
        const selected = (!exposition || editingReference) && current === type.key;
        return <button key={type.key} type="button" className="chrome-type" aria-pressed={selected}
          aria-label={type.title} title={exposition && !editingReference ? 'Back to your cards' : `${type.title}: ${type.summary}`} onClick={() => onType(type.key)}>
          <ChromeIcon name={type.icon} size={16} />{labels && <span>{type.title}</span>}
        </button>;
      })}
      <button type="button" className="chrome-type chrome-exposition-switch" aria-pressed={exposition} aria-label="Exposition" title={exposition ? 'Return to cards' : 'Open Exposition'} onClick={onExposition}>
        <ChromeIcon name="exposition" size={15} />{labels && <span>Exposition</span>}
      </button>
    </div>
    {children}
    <span className="chrome-ribbon-spacer" data-window-drag={titleRow || undefined} />
    {trailing}
  </div>;
}

/**
 * Swift's status bar: notes folder menu, status, word count, Autosaved / Draft. The words come from
 * `text`, or from `getText()` re-read when `version` changes (so typing does not re-render the app).
 * `liveStatus` keeps the app's existing #status live region (its exact text) for assistive tech and tests.
 */
export function StatusBar({ location, locationItems = [], status = '', text = null, getText = null, version = '', saved = true, liveStatus = null, messageOnly = false }) {
  const [words, setWords] = useState(null);
  useEffect(() => {
    if (messageOnly) return;
    const timer = setTimeout(() => setWords(wordCount(text ?? getText?.() ?? '')), words == null ? 0 : 300);
    return () => clearTimeout(timer);
  }, [text, version, messageOnly]); // eslint-disable-line react-hooks/exhaustive-deps
  if (messageOnly) return <div className="touch-workspace-status" data-message={status ? true : undefined}>
    <span className={status ? undefined : 'chrome-visually-hidden'} id="status" role="status">{status || liveStatus}</span>
  </div>;
  return <footer className="chrome-status">
    {locationItems.length ? <ChromeMenu label={location} icon="folder" items={locationItems} /> :
      <span className="chrome-status-location"><ChromeIcon name="folder" size={11} />{location}</span>}
    <span className="chrome-status-message" aria-hidden={liveStatus != null || undefined} role={liveStatus == null ? 'status' : undefined}>{status}</span>
    {liveStatus != null && <span id="status" role="status" className="chrome-visually-hidden">{liveStatus}</span>}
    <span className="chrome-status-words">{wordLabel(words)}</span>
    <span className="chrome-status-divider" aria-hidden="true" />
    <span className={`chrome-status-saved${saved ? '' : ' draft'}`}>
      {saved ? <ChromeIcon name="check" size={10} /> : <span className="chrome-status-dot" />}{saved ? 'Autosaved' : 'Draft'}
    </span>
  </footer>;
}

/**
 * Swift's title row: sidebar button, "Notebauer", back and forward; then Go to Card, the Preview
 * layout menu, card actions and Print. On macOS the window buttons share the same row.
 */
export function TitleBar({ title = 'Notebauer', touch = false, libraryVisible = true, onToggleLibrary, canBack = false, canForward = false, onBack, onForward,
  onSearch, arrangement, arrangements = [], onArrangement, cardActions = [], onPrint, printDisabled = false, zoom = 1, workspace, trailing }) {
  const toggle = sidebarButton(libraryVisible);
  const bar = useRef(null);
  const mac = !touch && /Mac/i.test(navigator.platform);
  useEffect(() => {
    if (!mac) return;
    const node = bar.current;
    let frame;
    function report() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const regions = [...node.querySelectorAll('[data-window-drag]')].map(element => {
          const { left, top, width, height } = element.getBoundingClientRect();
          return [left, top, width, height].map(value => value * zoom);
        });
        void invoke('set_title_drag_regions', { regions }).catch(console.error);
      });
    }
    const observer = new ResizeObserver(report);
    observer.observe(node);
    for (const region of node.querySelectorAll('[data-window-drag]')) observer.observe(region);
    report();
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [mac, zoom, Boolean(onSearch), Boolean(onArrangement), Boolean(onPrint), Boolean(workspace)]);
  return <header ref={bar} className={`chrome-titlebar${workspace ? ' exposition-titlebar' : ''}`} style={mac ? { paddingLeft: 84 / zoom, '--title-leading-button': `${20 / zoom}px`, '--title-gap': `${12 / zoom}px` } : undefined}>
    {onToggleLibrary && <button type="button" className="chrome-title-button" title={`${toggle.help} (⌃⌘1)`} aria-label={toggle.help}
      aria-controls="card-library" aria-expanded={libraryVisible} onClick={onToggleLibrary}><ChromeIcon name={toggle.icon} /></button>}
    {workspace ?? <>
    <h1 className="chrome-title" data-window-drag={touch ? undefined : true}>{title}</h1>
    <span className="chrome-history">
      <button type="button" className="chrome-title-button" title="Back to the previous card (⌘[)" aria-label="Back" disabled={!canBack} onClick={onBack}>
        <ChromeIcon name="back" /></button>
      <button type="button" className="chrome-title-button" title="Forward to the next visited card (⌘])" aria-label="Forward" disabled={!canForward} onClick={onForward}>
        <ChromeIcon name="forward" /></button>
    </span>
    <span className="chrome-title-spacer" data-window-drag={touch ? undefined : true} />
    {onSearch && <button type="button" className="chrome-title-button" title="Go to a card (⌘O)" aria-label="Go to a card" onClick={onSearch}>
      <ChromeIcon name="search" /></button>}
    {onArrangement && <ChromeMenu label="Layout: move the Preview" icon={ARRANGEMENT_ICONS[arrangement] ?? 'previewRight'} bare iconSize={16}
      items={arrangements.map(([key, name]) => ({ label: name, checked: key === arrangement, run: () => onArrangement(key) }))} />}
    {cardActions.length > 0 && <ChromeMenu label="Card actions" icon="more" bare iconSize={16} items={cardActions} />}
    {onPrint && <button type="button" className="chrome-print" title="Print or save a PDF (⌘P)" disabled={printDisabled} onClick={onPrint}>
      <ChromeIcon name="printerFill" size={15} /><span>Print</span></button>}
    </>}
    {trailing}
  </header>;
}

export const SECTION_TYPE = 'application/x-notebauer-section';

/**
 * The chosen section's stack (Swift's stack beside the manuscript): open, drag into the text, or
 * remove. Drop cards (from the stack or the card list) on a card to put them before it, or on the
 * end zone to put them last (Swift's place).
 */
export function SectionStack({ section, cards, allCards, manuscriptPath, folders, groups, showColors, current, collapsed, toggle, touch,
  jump, open, insert, insertLink, cite, remove, unlink, add, addGroup, unlinkGroup, makeSection, context, moveSection, place = null,
  chooseCard, isChosen, printSelection, moveTargets, moveCard, textFor }) {
  const [target, setTarget] = useState(null);
  const over = (event, key) => {
    const effect = place && researchDragEffect(event.dataTransfer, event.altKey);
    if (!effect) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = effect;
    setTarget(key);
  };
  const drop = (event, beforeId) => {
    event.preventDefault();
    setTarget(null);
    const cards = readResearchDrag(event.dataTransfer);
    if (cards.ids.length || cards.folder) place?.(cards, beforeId, researchDragEffect(event.dataTransfer, event.altKey) === 'move');
  };
  function cardMenu(event, card, index) {
    const reorder = before => place({ ids: [card.id], section: section.key, manuscript: manuscriptPath }, before, true);
    context(event, [
      ['Open Beside', () => open(card)], ['Insert Passage', () => insert(card)], ['Cite Card', () => cite(card)],
      ...(touch && insertLink ? [['Insert Link', () => insertLink(card)]] : []),
      ...(touch && place && index > 0 ? [['Move Earlier', () => reorder(cards[index - 1].id)]] : []),
      ...(touch && place && index < cards.length - 1 ? [['Move Later', () => reorder(cards[index + 2]?.id)]] : []),
      ...(printSelection ? [printSelection(card)] : []),
      ...(moveTargets.length ? [{ label: 'Move to Section', children: moveTargets.map(target => ({
        label: target.key, depth: target.level - 1, run: () => moveCard(card, target),
      })) }] : []),
      ...(makeSection ? [
        ['Make Chapter from Card', () => makeSection(card, 1)],
        ['Make Section from Card', () => makeSection(card, 2)],
        ['Make Subsection from Card', () => makeSection(card, 3)],
      ] : []),
      ['Copy Card Link', () => navigator.clipboard?.writeText(cardLink(card.id, allCards))],
      ['Remove from This Stack', () => remove(card)],
    ]);
  }
  return <section className="chrome-stack" aria-label={`Stack: ${section.title}`}
    data-section={section.key} style={{ '--section-depth': section.level }} data-current={current || undefined}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setTarget(null); }}>
    <div className={`chrome-stack-header${target === 'header' ? ' drop-before' : ''}`}
      onDragOver={event => {
        if (moveSection && event.dataTransfer.types.includes(SECTION_TYPE)) {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          setTarget('header');
        } else over(event, 'header');
      }}
      onDrop={event => {
        const key = event.dataTransfer.getData(SECTION_TYPE);
        if (key && moveSection) {
          event.preventDefault();
          setTarget(null);
          if (key !== section.key) moveSection(key, section.key);
        } else drop(event, null);
      }}
      onContextMenu={context ? event => context(event, [
        ['Go to Section', jump], [collapsed ? 'Open Stack' : 'Fold Stack', toggle],
        ...(add ? [['Add Card…', add]] : []), ...(addGroup ? [['Link Board Group…', addGroup]] : []),
      ]) : undefined}>
      <button type="button" className="chrome-stack-tool" aria-expanded={!collapsed}
        aria-label={`${collapsed ? 'Expand' : 'Fold'} ${section.title}`} onClick={toggle}><ChromeIcon name={collapsed ? 'disclosure' : 'chevron'} size={13} /></button>
      <h3><button type="button" onClick={jump} title={moveSection ? 'Go to this section or drag to move it' : 'Go to this section'}
        draggable={moveSection ? true : undefined} onDragStart={moveSection ? event => {
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData(SECTION_TYPE, section.key);
        } : undefined}>{section.title}</button></h3>
      <span className="chrome-outline-count">{cards.length}</span>
      {add && <button type="button" className="chrome-stack-tool" aria-label={`Add cards to ${section.title}`}
        title="Add card" onClick={add}><ChromeIcon name="plus" size={12} /></button>}
    </div>
    {!collapsed && (folders.length > 0 || groups.length > 0) && <ul className="chrome-stack-folders">
      {folders.map(folder => <li key={folder}>
        <ChromeIcon name="folder" size={12} /><span title={folder}>{folder.split('/').at(-1)}</span>
        {unlink && <button type="button" className="chrome-stack-tool" onClick={() => unlink(folder)}
          aria-label={`Unlink ${folder}`} title="Unlink folder"><ChromeIcon name="close" size={13} /></button>}
      </li>)}
      {groups.map(group => <li key={`${group.board}:${group.id}`}>
        <ChromeIcon name="boards" size={13} /><span title={group.title}>{group.title}</span>
        {unlinkGroup && <button type="button" className="chrome-stack-tool" onClick={() => unlinkGroup(group)}
          aria-label={`Unlink group ${group.title}`} title="Unlink board group"><ChromeIcon name="close" size={13} /></button>}
      </li>)}
    </ul>}
    {!collapsed && (cards.length ? <ul>
      {cards.map((card, index) => {
        const passage = textFor?.(card.id) ?? card.preview;
        return <li key={card.id} className={target === card.id ? 'drop-before' : undefined}
          onDragOver={event => over(event, card.id)} onDrop={event => drop(event, card.id)}>
          <button type="button" className="chrome-stack-card" title={card.id} draggable="true" aria-pressed={isChosen(card)}
            aria-description={touch ? 'Open the card' : 'Double-click or press Enter to open the card'}
            onClick={event => touch && !event.metaKey && !event.ctrlKey && !event.shiftKey ? open(card) : chooseCard(event, card)}
            onDoubleClick={touch ? undefined : () => open(card)}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault();
                open(card);
              } else if (context && (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey))) cardMenu(event, card, index);
            }}
            onContextMenu={context ? event => cardMenu(event, card, index) : undefined}
            onDragStart={event => writeCardDrag(event.dataTransfer, [card.id], allCards, section.key, manuscriptPath)}>
            {showColors && card.color && <span className="card-label-mark" data-color={card.color} role="img" aria-label={`Colour label: ${card.color}`} />}
            <span className="chrome-stack-card-content">
              <span className="chrome-stack-card-title">{card.title}</span>
              {passage && <span className="chrome-stack-card-excerpt">{passage}</span>}
            </span>
          </button>
          <button type="button" className="chrome-stack-tool" aria-label={`Insert ${card.title}`} title="Insert card text"
            onClick={() => insert(card)}><ChromeIcon name="exposition" size={14} /></button>
          <button type="button" className="chrome-stack-tool" aria-label={`Cite ${card.title}`} title="Cite card"
            onClick={() => cite(card)}><ChromeIcon name="quote" size={14} /></button>
          {touch && context && <button type="button" className="chrome-stack-tool touch-research-actions" aria-label={`Actions for ${card.title}`}
            onClick={event => cardMenu(event, card, index)}><ChromeIcon name="more" size={16} /></button>}
          {!touch && remove && <button type="button" className="chrome-stack-tool" aria-label={`Remove ${card.title} from this stack`} title="Remove from this stack"
            onClick={() => remove(card)}><ChromeIcon name="close" size={13} /></button>}
        </li>;
      })}
      {place && <li className={`chrome-stack-end${target === 'end' ? ' drop-before' : ''}`} aria-hidden="true"
        onDragOver={event => over(event, 'end')} onDrop={event => drop(event, null)} />}
    </ul> : <p className={target === 'end' ? 'drop-before' : undefined}
      onDragOver={event => over(event, 'end')} onDrop={event => drop(event, null)}>{touch ? 'No cards in this section.' : 'Drop cards here'}</p>)}
  </section>;
}
