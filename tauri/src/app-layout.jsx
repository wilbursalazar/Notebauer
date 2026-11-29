import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { APPEARANCES, ARRANGEMENT_ICONS, CARD_TYPES, EDITOR_SIZES, NEW_CARD_TYPES, railHelp, sidebarButton, titleDragRegion, wordCount, wordLabel } from './app-layout.js';
import './app-layout.css';

// Swift's window chrome for the Tauri port: the icon rail (CardSidebar.iconRail), the list header
// (CardSidebar.noteListContent), the card-type ribbon (ContentView+CardTypes) and the status bar
// (NotebauerChrome.NotebauerStatusBar). Not wired into main.jsx yet; see CARD-LIBRARY-HANDOFF.md.

const paths = {
  cards: <path d="M3.5 6h9v7.5h-9zM5 4h6M6.5 2h3" />,
  clock: <><circle cx="8" cy="8" r="6" /><path d="M8 4.6V8l2.4 1.6" /></>,
  star: <path d="m8 1.9 1.85 3.9 4.25.55-3.1 2.95.8 4.2L8 11.45 4.2 13.5l.8-4.2-3.1-2.95 4.25-.55z" />,
  printer: <path d="M4.5 6V2.5h7V6M4.5 11.5H3a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v3.5a1 1 0 0 1-1 1h-1.5M4.5 9.5h7v4h-7z" />,
  media: <path d="M2.5 2.5h2.6v11H2.5zM6.6 2.5h2.6v11H6.6zM10.4 3.2l2.4-.7 2.2 10.6-2.4.6z" />,
  search: <><circle cx="7" cy="7" r="4.5" /><path d="m10.4 10.4 3.6 3.6" /></>,
  boards: <path d="M2.5 2.5h4.5V7H2.5zM9 2.5h4.5V7H9zM2.5 9h4.5v4.5H2.5zM9 9h4.5v4.5H9z" />,
  index: <><path d="M3.5 2h8.5a.5.5 0 0 1 .5.5v11a.5.5 0 0 1-.5.5H3.5zM3.5 2v12" /><path d="m6.2 10.5 1.6-5 1.6 5M6.8 8.8h2" /></>,
  bibliography: <path d="M3.5 2h8.5a.5.5 0 0 1 .5.5v11a.5.5 0 0 1-.5.5H3.5zM3.5 2v12M6 5h4M6 7.5h4M6 10h2.5" />,
  refresh: <path d="M13 8a5 5 0 1 1-1.5-3.55M13 2.5v2.5h-2.5" />,
  settings: <><circle cx="8" cy="8" r="2.2" /><path d="M8 1.8v1.7M8 12.5v1.7M1.8 8h1.7M12.5 8h1.7M3.6 3.6l1.2 1.2M11.2 11.2l1.2 1.2M3.6 12.4l1.2-1.2M11.2 4.8l1.2-1.2" /></>,
  plus: <path d="M8 3v10M3 8h10" />,
  sort: <path d="M5 13V3M2.6 5.4 5 3l2.4 2.4M11 3v10M8.6 10.6 11 13l2.4-2.4" />,
  folder: <path d="M1.8 4.2a1 1 0 0 1 1-1h3.4l1.4 1.5h5.6a1 1 0 0 1 1 1v6.6a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1z" />,
  research: <path d="M2.5 2.5h2.6v11H2.5zM6.6 2.5h2.6v11H6.6zM10.4 3.2l2.4-.7 2.2 10.6-2.4.6z" />,
  zettel: <path d="M6.2 2 4.8 14M11.2 2 9.8 14M2.5 5.8h11M2 10.2h11" />,
  quick: <path fill="currentColor" stroke="none" d="M9.2 1.5 3.4 9.1h4l-1 5.4 5.9-7.7h-4z" />,
  exposition: <path d="M4 1.8h5.5L12.5 5v9.2H4zM9.3 1.8V5h3.2M6 8h4.5M6 10.5h4.5" />,
  promote: <><circle cx="8" cy="8" r="6" /><path d="M6 10l4-4M6.5 6H10v3.5" /></>,
  workspaces: <path d="M2.5 2.5h4.5V7H2.5zM9 2.5h4.5V7H9zM2.5 9h4.5v4.5H2.5zM9 9h4.5v4.5H9z" />,
  chevron: <path d="m4.5 6.5 3.5 3.5 3.5-3.5" />,
  check: <path d="m3 8.5 3 3 7-7" />,
  sidebarLeft: <><rect x="1.8" y="2.8" width="12.4" height="10.4" rx="2" /><path d="M6 2.8v10.4M3.4 5.4h1M3.4 7.4h1M3.4 9.4h1" /></>,
  sidebarSquares: <><rect x="1.8" y="2.8" width="12.4" height="10.4" rx="2" /><path d="M6 2.8v10.4" /><rect x="3" y="4.6" width="1.8" height="1.6" rx=".3" fill="currentColor" stroke="none" /><rect x="3" y="7.2" width="1.8" height="1.6" rx=".3" fill="currentColor" stroke="none" /></>,
  rectangle: <rect x="1.8" y="2.8" width="12.4" height="10.4" rx="2" />,
  back: <path d="M10 3 5 8l5 5" />,
  forward: <path d="m6 3 5 5-5 5" />,
  previewRight: <><rect x="1.8" y="2.8" width="12.4" height="10.4" rx="2" /><path d="M8 2.8h4.2a2 2 0 0 1 2 2v6.4a2 2 0 0 1-2 2H8z" fill="currentColor" /></>,
  previewLeft: <><rect x="1.8" y="2.8" width="12.4" height="10.4" rx="2" /><path d="M8 2.8H3.8a2 2 0 0 0-2 2v6.4a2 2 0 0 0 2 2H8z" fill="currentColor" /></>,
  previewBelow: <><rect x="1.8" y="2.8" width="12.4" height="10.4" rx="2" /><path d="M1.8 8h12.4v3.2a2 2 0 0 1-2 2H3.8a2 2 0 0 1-2-2z" fill="currentColor" /></>,
  more: <><circle cx="8" cy="8" r="6" /><circle cx="5.2" cy="8" r=".6" fill="currentColor" /><circle cx="8" cy="8" r=".6" fill="currentColor" /><circle cx="10.8" cy="8" r=".6" fill="currentColor" /></>,
  printerFill: <><path d="M4.5 5.5V2.5h7v3" /><path fill="currentColor" stroke="none" d="M3 5.8h10a1.5 1.5 0 0 1 1.5 1.5v3.4A1.3 1.3 0 0 1 13.2 12H12V9.2H4V12H2.8a1.3 1.3 0 0 1-1.3-1.3V7.3A1.5 1.5 0 0 1 3 5.8z" /><path d="M4.5 9.5h7v4h-7z" /></>,
};

export function ChromeIcon({ name, size = 16 }) {
  const shape = paths[name];
  if (!shape) return null;
  return <svg className="chrome-icon" viewBox="0 0 16 16" width={size} height={size} fill="none" stroke="currentColor"
    strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{shape}</svg>;
}

/** Swift's icon rail: one click per list or place; arrow keys move between icons. */
export function IconRail({ items, current, onSelect, onRefresh, onSettings, refreshDisabled = false }) {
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
        className="chrome-rail-button" aria-current={selected ? 'true' : undefined} title={railHelp(item)}
        aria-label={item.title + (item.count != null ? `, ${item.count}` : '')} onClick={() => onSelect(item.key)}>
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
export function LibraryHeader({ icon = 'cards', title, newLabel = 'New Card', onNew, onPrint, printDisabled = false, sort = null }) {
  return <div className="chrome-list-header">
    <span className="chrome-list-icon"><ChromeIcon name={icon} /></span>
    <h2 className="chrome-list-title" title={title}>{title}</h2>
    {onNew && <button type="button" className="chrome-icon-button" title={newLabel} aria-label={newLabel} onClick={onNew}><ChromeIcon name="plus" /></button>}
    {onPrint && <button type="button" className="chrome-icon-button" title="Print every card in this list" aria-label="Print every card in this list"
      disabled={printDisabled} onClick={onPrint}><ChromeIcon name="printer" /></button>}
    {sort}
  </div>;
}

/** A small menu button (Swift's borderless Menu): items are { label, run, checked, disabled } or '-'. */
export function ChromeMenu({ label, icon, items, compact = false, bare = false, iconSize = 12 }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const entries = useRef([]);
  useEffect(() => {
    if (!open) return undefined;
    const outside = event => { if (!root.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('pointerdown', outside, true);
    requestAnimationFrame(() => entries.current.find(Boolean)?.focus());
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [open]);
  function onKeyDown(event) {
    if (!open) return;
    const live = entries.current.filter(node => node && !node.disabled);
    const at = live.indexOf(document.activeElement);
    if (event.key === 'Escape') { event.preventDefault(); setOpen(false); root.current?.querySelector('.chrome-menu-button')?.focus(); }
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      live[(at + (event.key === 'ArrowDown' ? 1 : -1) + live.length) % live.length]?.focus();
    }
  }
  return <div className="chrome-menu" ref={root} onKeyDown={onKeyDown}>
    <button type="button" className={`chrome-menu-button${bare ? ' bare' : ''}`} aria-haspopup="menu" aria-expanded={open} title={label}
      aria-label={label} onClick={() => setOpen(value => !value)}>
      {icon && <ChromeIcon name={icon} size={iconSize} />}{!compact && !bare && <span>{label}</span>}{!bare && <ChromeIcon name="chevron" size={10} />}
    </button>
    {open && <div className="chrome-menu-list" role="menu">
      {items.map((item, index) => item === '-' ? <div key={index} className="chrome-menu-separator" role="separator" /> :
        <button key={index} type="button" role="menuitem" disabled={item.disabled} ref={node => { entries.current[index] = node; }}
          onClick={() => { setOpen(false); item.run(); }}>
          <span className="chrome-menu-check">{item.checked ? <ChromeIcon name="check" size={12} /> : null}</span>{item.label}
        </button>)}
    </div>}
  </div>;
}

const COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple'];

/** Swift's colour-label dot: dashed when none, filled with the label's colour otherwise. */
export function ColorDot({ color = null, onChange }) {
  return <ChromeMenuDot color={color} items={[
    ...COLORS.map(name => ({ label: name[0].toUpperCase() + name.slice(1), checked: color === name, run: () => onChange(name) })),
    '-', { label: 'No Colour', disabled: !color, run: () => onChange(null) },
  ]} />;
}

function ChromeMenuDot({ color, items }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const outside = event => { if (!root.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [open]);
  return <div className="chrome-menu" ref={root} onKeyDown={event => { if (event.key === 'Escape') setOpen(false); }}>
    <button type="button" className={`chrome-color-dot${color ? '' : ' none'}`} data-color={color ?? undefined}
      aria-label={`Colour label: ${color ?? 'none'}`} title="Colour label" aria-haspopup="menu" aria-expanded={open}
      onClick={() => setOpen(value => !value)} />
    {open && <div className="chrome-menu-list" role="menu">
      {items.map((item, index) => item === '-' ? <div key={index} className="chrome-menu-separator" role="separator" /> :
        <button key={index} type="button" role="menuitem" disabled={item.disabled} onClick={() => { setOpen(false); item.run(); }}>
          <span className="chrome-menu-swatch" data-color={COLORS.includes(item.label.toLowerCase()) ? item.label.toLowerCase() : undefined} />
          {item.label}{item.checked ? ' ✓' : ''}
        </button>)}
    </div>}
  </div>;
}

/** Swift's TagBox: type a tag (the tags already used are offered); Return sets it as the card's theme. */
export function TagBox({ tags = [], cardTags = [], onTag }) {
  const [text, setText] = useState('');
  const listId = useRef(`chrome-tags-${Math.random().toString(36).slice(2)}`).current;
  function commit() {
    const tag = text.trim().replace(/^#/, '');
    if (!tag) return;
    onTag(tag);
    setText('');
  }
  return <>
    <input className="chrome-tag-box" type="text" value={text} list={listId} placeholder={cardTags.length ? 'Add tag' : '#tag'}
      aria-label="Tag" onChange={event => setText(event.target.value)}
      onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commit(); } else if (event.key === 'Escape') setText(''); }} />
    <datalist id={listId}>{tags.map(tag => <option key={tag} value={`#${tag}`} />)}</datalist>
  </>;
}

/** Swift's card-type ribbon: Research, Zettel, Quick | Exposition, then the current card's controls. */
export function CardTypeBar({ current, exposition = false, onType, onExposition, labels = true, children = null, trailing = null }) {
  return <div className="chrome-ribbon">
    <div className="chrome-types" role="group" aria-label="Card type">
      {CARD_TYPES.map(type => {
        const selected = !exposition && current === type.key;
        return <button key={type.key} type="button" className="chrome-type" aria-pressed={selected}
          title={exposition ? 'Back to your cards' : `${type.title}: ${type.summary}`} onClick={() => onType(type.key)}>
          <ChromeIcon name={type.icon} size={12} />{labels && <span>{type.title}</span>}
        </button>;
      })}
      <span className="chrome-types-divider" aria-hidden="true" />
      <button type="button" className="chrome-type" aria-pressed={exposition} title="Exposition: write a manuscript from your cards" onClick={onExposition}>
        <ChromeIcon name="exposition" size={12} />{labels && <span>Exposition</span>}
      </button>
    </div>
    {children}
    <span className="chrome-ribbon-spacer" />
    {trailing}
  </div>;
}

/**
 * Swift's status bar: notes folder menu, status, word count, Autosaved / Draft. The words come from
 * `text`, or from `getText()` re-read when `version` changes (so typing does not re-render the app).
 * `liveStatus` keeps the app's existing #status live region (its exact text) for assistive tech and tests.
 */
export function StatusBar({ location, locationItems = [], status = '', text = null, getText = null, version = '', saved = true, liveStatus = null }) {
  const [words, setWords] = useState(null);
  useEffect(() => {
    const timer = setTimeout(() => setWords(wordCount(text ?? getText?.() ?? '')), words == null ? 0 : 300);
    return () => clearTimeout(timer);
  }, [text, version]); // eslint-disable-line react-hooks/exhaustive-deps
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
 * layout menu, card actions and Print. 40 tall; `inset` leaves room for the window's own buttons
 * (84 with an overlay title bar). The bar is a drag region for moving the window.
 */
export function TitleBar({ title = 'Notebauer', sidebars, onCycleSidebars, canBack = false, canForward = false, onBack, onForward,
  onSearch, arrangement, arrangements = [], onArrangement, cardActions = [], onPrint, printDisabled = false, inset = 84, onDragRegion = null }) {
  const toggle = sidebarButton(sidebars ?? { library: true, list: true });
  // "deep": a press anywhere on the bar that isn't a button or menu moves the window (Tauri's drag.js);
  // the bare attribute only counted presses on the bar element itself, not on its title or gaps.
  // onDragRegion (macOS): report where the bar and its controls are, whenever that changes, so the
  // native event monitor can drag the window from the rest of the bar (window_drag_macos.m).
  const bar = useRef(null);
  const sent = useRef('');
  const [layoutTick, setLayoutTick] = useState(0);
  useEffect(() => {
    if (!onDragRegion || !bar.current) return undefined;
    const observer = new ResizeObserver(() => setLayoutTick(tick => tick + 1));
    observer.observe(bar.current);
    const resized = () => setLayoutTick(tick => tick + 1);
    window.addEventListener('resize', resized);
    return () => { observer.disconnect(); window.removeEventListener('resize', resized); };
  }, [onDragRegion]);
  useLayoutEffect(() => {
    if (!onDragRegion || !bar.current) return;
    const controls = [...bar.current.querySelectorAll('button, a, input, select, textarea, [role="menu"], [role="menuitem"]')]
      .map(node => node.getBoundingClientRect());
    const region = titleDragRegion(bar.current.getBoundingClientRect(), inset, controls);
    const key = JSON.stringify(region);
    if (key !== sent.current) {
      sent.current = key;
      onDragRegion(region);
    }
  });
  return <header ref={bar} className="chrome-titlebar" data-tauri-drag-region="deep" style={{ paddingLeft: inset }} data-layout={layoutTick}>
    {onCycleSidebars && <button type="button" className="chrome-title-button" title={`${toggle.help} (⌃⌘1)`} aria-label={toggle.help}
      onClick={onCycleSidebars}><ChromeIcon name={toggle.icon} /></button>}
    <h1 className="chrome-title">{title}</h1>
    <span className="chrome-history">
      <button type="button" className="chrome-title-button" title="Back to the previous card (⌘[)" aria-label="Back" disabled={!canBack} onClick={onBack}>
        <ChromeIcon name="back" /></button>
      <button type="button" className="chrome-title-button" title="Forward to the next visited card (⌘])" aria-label="Forward" disabled={!canForward} onClick={onForward}>
        <ChromeIcon name="forward" /></button>
    </span>
    <span className="chrome-title-spacer" />
    {onSearch && <button type="button" className="chrome-title-button" title="Go to a card (⌘K)" aria-label="Go to a card" onClick={onSearch}>
      <ChromeIcon name="search" /></button>}
    {onArrangement && <ChromeMenu label="Layout: move the Preview" icon={ARRANGEMENT_ICONS[arrangement] ?? 'previewRight'} bare iconSize={16}
      items={arrangements.map(([key, name]) => ({ label: name, checked: key === arrangement, run: () => onArrangement(key) }))} />}
    {cardActions.length > 0 && <ChromeMenu label="Card actions" icon="more" bare iconSize={16} items={cardActions} />}
    {onPrint && <button type="button" className="chrome-print" title="Print or save a PDF (⌘P)" disabled={printDisabled} onClick={onPrint}>
      <ChromeIcon name="printerFill" size={15} /><span>Print</span></button>}
  </header>;
}

/**
 * Settings (Swift's WorkflowSettings, core options): General (appearance, text size, card preview
 * and output), Cards (what New Card makes, window layout) and Folders (the notes folder).
 * `values` and `change(key, value)` come from the app; nothing here stores anything itself.
 */
export function SettingsDialog({ open, close, values, change, arrangements = [], vaultName = '', onChooseFolder, onShowFolder }) {
  const dialog = useRef(null);
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (open && !node.open) node.showModal();
    if (!open && node.open) node.close();
  }, [open]);
  const select = (key, label, options) => <label className="chrome-setting">
    <span>{label}</span>
    <select value={values[key]} onChange={event => change(key, event.target.value)}>
      {options.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
    </select>
  </label>;
  return <dialog ref={dialog} className="chrome-settings" aria-label="Settings" onClose={close} onCancel={close}>
    <header><h2>Settings</h2><button type="button" className="chrome-icon-button" aria-label="Close Settings" onClick={close}>×</button></header>
    <section aria-label="General">
      <h3>General</h3>
      {select('appearance', 'Appearance', APPEARANCES)}
      {select('editorSize', 'Text size', EDITOR_SIZES)}
      {select('output', 'Card preview and output', [['card', 'Index Card'], ['document', 'Document']])}
    </section>
    <section aria-label="Cards">
      <h3>Cards</h3>
      {select('newCardType', 'New card type (⌘N)', NEW_CARD_TYPES)}
      {select('arrangement', 'Window layout', arrangements)}
    </section>
    <section aria-label="Folders">
      <h3>Folders</h3>
      <div className="chrome-setting"><span>Notes folder</span><strong title={vaultName}>{vaultName || 'None chosen'}</strong></div>
      <div className="chrome-setting-actions">
        <button type="button" onClick={onChooseFolder}>Choose Another Folder…</button>
        {vaultName && onShowFolder && <button type="button" onClick={onShowFolder}>Show in Finder</button>}
      </div>
    </section>
  </dialog>;
}

const SECTION_TYPE = 'application/x-notebauer-section';
const LIBRARY_TYPE = 'application/x-notebauer-library';
const draggedCards = event => {
  try { return JSON.parse(event.dataTransfer.getData(LIBRARY_TYPE) || 'null')?.cards ?? []; } catch { return []; }
};

/**
 * Swift's Exposition outline: the manuscript's chapters, sections and subsections. Click to go
 * there and show its stack; drop cards on a section to add them to its stack; drag a section
 * (with its text) before another, or to the end.
 */
export function ManuscriptOutline({ sections, current, select, counts = {}, onDropCards = null, onMoveSection = null }) {
  const [target, setTarget] = useState(null);
  const accepts = event => event.dataTransfer.types.includes(LIBRARY_TYPE) ? 'cards' : event.dataTransfer.types.includes(SECTION_TYPE) ? 'section' : null;
  const over = (event, key) => {
    const kind = accepts(event);
    if (!kind || (kind === 'cards' && !onDropCards) || (kind === 'section' && !onMoveSection) || (kind === 'cards' && key === 'end')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = kind === 'cards' ? 'copy' : 'move';
    setTarget(key);
  };
  const drop = (event, key) => {
    event.preventDefault();
    setTarget(null);
    const section = event.dataTransfer.getData(SECTION_TYPE);
    if (section) { if (section !== key) onMoveSection?.(section, key === 'end' ? null : key); return; }
    const cards = draggedCards(event);
    if (cards.length && key !== 'end') onDropCards?.(key, cards);
  };
  return <nav className="chrome-outline" aria-label="Outline">
    <h3>Outline</h3>
    {sections.length ? <ul onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setTarget(null); }}>
      {sections.map(section => <li key={section.key}>
        <button type="button" className={`chrome-outline-item level-${section.level}${target === section.key ? ' drop-target' : ''}`}
          aria-current={section.key === current ? 'true' : undefined} title="Drag to move this section. Drop cards here to add them to its stack."
          draggable={onMoveSection ? 'true' : undefined}
          onDragStart={onMoveSection ? event => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData(SECTION_TYPE, section.key); } : undefined}
          onDragOver={event => over(event, section.key)} onDrop={event => drop(event, section.key)}
          onClick={() => select(section)}>
          <span>{section.title}</span>{counts[section.key] ? <span className="chrome-outline-count">{counts[section.key]}</span> : null}
        </button>
      </li>)}
      {onMoveSection && <li className={`chrome-outline-end${target === 'end' ? ' drop-target' : ''}`} aria-hidden="true"
        onDragOver={event => over(event, 'end')} onDrop={event => drop(event, 'end')} />}
    </ul> : <p>Start a line with # for a chapter, ## for a section or ### for a subsection. Then drop cards on it to gather its research.</p>}
  </nav>;
}

/**
 * The chosen section's stack (Swift's stack beside the manuscript): open, drag into the text, or
 * remove. Drop cards (from the stack or the card list) on a card to put them before it, or on the
 * end zone to put them last (Swift's place).
 */
export function SectionStack({ title, cards, open, remove, place = null }) {
  const [target, setTarget] = useState(null);
  const over = (event, key) => {
    if (!place || !event.dataTransfer.types.includes(LIBRARY_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setTarget(key);
  };
  const drop = (event, beforeId) => {
    event.preventDefault();
    setTarget(null);
    const ids = draggedCards(event);
    if (ids.length) place?.(ids, beforeId);
  };
  return <section className="chrome-stack" aria-label={`Stack: ${title}`}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setTarget(null); }}>
    <h3>Stack · {title}</h3>
    {cards.length ? <ul>
      {cards.map(card => <li key={card.id} className={target === card.id ? 'drop-before' : undefined}
        onDragOver={event => over(event, card.id)} onDrop={event => drop(event, card.id)}>
        <button type="button" className="chrome-stack-card" title={card.id} draggable="true" onClick={() => open(card)}
          onDragStart={event => {
            event.dataTransfer.effectAllowed = 'copyMove';
            event.dataTransfer.setData(LIBRARY_TYPE, JSON.stringify({ cards: [card.id] }));
            event.dataTransfer.setData('text/plain', `[[${card.id.split('/').at(-1).replace(/\.md$/i, '')}]]`);
          }}>{card.title}</button>
        <button type="button" className="chrome-stack-remove" aria-label={`Remove ${card.title} from this stack`} title="Remove from this stack"
          onClick={() => remove(card)}>×</button>
      </li>)}
      {place && <li className={`chrome-stack-end${target === 'end' ? ' drop-before' : ''}`} aria-hidden="true"
        onDragOver={event => over(event, 'end')} onDrop={event => drop(event, null)} />}
    </ul> : <p onDragOver={event => over(event, 'end')} onDrop={event => drop(event, null)}>Drop cards here, or on this section in the outline, to gather them.</p>}
  </section>;
}
