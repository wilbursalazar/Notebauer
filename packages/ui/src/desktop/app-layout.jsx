import React, { useEffect, useId, useRef, useState } from 'react';
import { invoke } from './backend.js';
import { formatWords } from './word-goals.js';
import { ARRANGEMENT_ICONS, CARD_TYPES, RAIL_DEFAULT, railHelp, railLayout, sidebarButton, wordCount, wordLabel } from './app-layout.js';
import { readResearchDrag, researchDragEffect, writeCardDrag } from './library-file-ops.js';
import { cardLink } from './card-links.js';
import { Glyph } from './icons.jsx';
import './app-layout.css';

// Swift's icon rail, list header, card-type ribbon and status bar.

export function ChromeIcon({ name, size = 18 }) {
  return <Glyph name={name} size={size} className="chrome-icon" />;
}

// Short names under the icons when they sit across the top of the sidebar (full names in tooltips).
const RAIL_LABELS = { inbox: 'Inbox', all: 'Cards', favorites: 'Starred', unprinted: 'To Print', media: 'Files', bibliography: 'Sources' };

export function IconRail({ items, current, onSelect, onRefresh, onSettings, refreshDisabled = false, navigationDisabled = false, layout, onLayout, onCustomize }) {
  const buttons = useRef([]);
  const dragged = useRef(null);
  const [dropAt, setDropAt] = useState(null);
  // Every icon the rail can show; the person picks which and in what order (layout).
  const all = [...items,
    ...(onRefresh ? [{ key: 'refresh', title: 'Refresh Notes', icon: 'refresh', action: true, disabled: refreshDisabled }] : []),
    ...(onSettings ? [{ key: 'settings', title: 'Settings', icon: 'settings', action: true, always: true }] : [])];
  const byKey = new Map(all.map(item => [item.key, item]));
  // Settings is always there, last; the rest are the person's choice.
  const choosable = all.filter(item => item.key !== 'settings');
  const shown = [...railLayout(layout, choosable.map(item => item.key)).map(key => byKey.get(key)), ...(byKey.has('settings') ? [byKey.get('settings')] : [])];
  function onKeyDown(event) {
    const live = buttons.current.filter(button => button && !button.disabled);
    const at = live.indexOf(document.activeElement);
    const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0;
    if (!step || at < 0) return;
    event.preventDefault();
    live[(at + step + live.length) % live.length]?.focus();
  }
  function choose(item, trigger) {
    if (item.key === 'refresh') onRefresh();
    else if (item.key === 'settings') onSettings();
    else onSelect(item.key, trigger);
  }
  // Right-click: show or hide each icon, or go back to the default set.
  function customize(event) {
    if (!onCustomize || !onLayout) return;
    event.preventDefault();
    const keys = shown.map(item => item.key).filter(key => key !== 'settings');
    onCustomize(event, [
      ...choosable.map(item => ({
        label: `${keys.includes(item.key) ? '✓' : '\u2003'}  ${item.title}`,
        disabled: keys.includes(item.key) && keys.length === 1,
        run: () => onLayout(keys.includes(item.key) ? keys.filter(key => key !== item.key) : [...keys, item.key]),
      })),
      '-',
      { label: 'Reset Icons', run: () => onLayout(RAIL_DEFAULT) },
    ]);
  }
  return <nav className="chrome-rail" aria-label="Library" onKeyDown={onKeyDown} onContextMenu={customize}>
    {shown.map((item, index) => {
      // Maps, Flashcards and Debate are screens: their icon is lit while they're open, like a place.
      const selected = item.key === current;
      const dropAfter = !item.always && index > shown.findIndex(entry => entry.key === dragged.current);
      const label = item.key === 'refresh' ? 'Refresh' : RAIL_LABELS[item.key] ?? item.title;
      return <button key={item.key} type="button" ref={node => { buttons.current[index] = node; }}
        className={`chrome-rail-button${dropAt === index ? (dropAfter ? ' rail-drop-after' : ' rail-drop-before') : ''}`}
        disabled={item.key === 'settings' ? false : item.key === 'refresh' ? item.disabled : navigationDisabled}
        aria-current={selected ? 'true' : undefined} title={railHelp(item)}
        aria-label={item.title + (item.count != null ? `, ${item.count}` : '')} onClick={event => choose(item, event.currentTarget)}
        draggable={Boolean(onLayout) && !item.always}
        onDragStart={event => { dragged.current = item.key; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/x-notebauer-rail', item.key); }}
        onDragOver={event => { if (!dragged.current) return; event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setDropAt(item.key === dragged.current ? null : index); }}
        onDragLeave={() => setDropAt(value => (value === index ? null : value))}
        onDrop={event => {
          const moving = dragged.current;
          if (!moving) return;
          event.preventDefault();
          dragged.current = null;
          setDropAt(null);
          if (moving === item.key) return;
          const keys = shown.map(entry => entry.key).filter(key => key !== moving && key !== 'settings');
          keys.splice(index, 0, moving);
          onLayout(keys);
        }}
        onDragEnd={() => { dragged.current = null; setDropAt(null); }}>
        <ChromeIcon name={item.icon} /><span className="chrome-rail-label" aria-hidden="true">{label}</span>
      </button>;
    })}
  </nav>;
}

/**
 * The list header: its title, New, and one menu holding what used to be separate buttons (sort,
 * print the list, filter by tag, back to Unfiled).
 */
export function LibraryHeader({ title, newLabel = 'New Card', onNew, onPrint, onAllCards, printDisabled = false, sorts = [], sort, onSort, tags = [], onTag, busy = false }) {
  const items = [
    ...(onSort ? sorts.map(([key, label]) => ({ label: `Sort by ${label}`, checked: sort === key, run: () => onSort(key) })) : []),
    ...(onPrint ? ['-', { label: 'Print Every Card in This List', disabled: printDisabled, run: onPrint }] : []),
    ...(onTag && tags.length ? ['-', ...tags.map(tag => ({ label: `Show #${tag}`, run: () => onTag(tag) }))] : []),
    ...(onAllCards ? ['-', { label: 'Show Unfiled', run: onAllCards }] : []),
  ].filter((item, index, all) => item !== '-' || (index > 0 && all[index - 1] !== '-'));
  return <div className="chrome-list-header">
    <h2 className="chrome-list-title" title={title}>{title}</h2>
    {onNew && <button type="button" className="chrome-icon-button" title={newLabel} aria-label={newLabel} onClick={onNew}><ChromeIcon name="plus" /></button>}
    {items.length > 0 && <ChromeMenu label="List options" icon="more" bare disabled={busy} items={items} />}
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
      {(typeof items === 'function' ? items() : items).map((item, index) => item === '-' ? <div key={index} className="chrome-menu-separator" role="separator" /> :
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

// No tag field: a tag is written anywhere in the card (Wilbur, 17 Dec). The card's tags stay findable here.
export function TagBox({ cardTags = [], onFind, onRemove, disabled }) {
  if (!cardTags.length) return null;
  return <div className="chrome-tags">
    {cardTags.length > 0 && <ChromeMenu label="Card tags" disabled={disabled}
      trigger={<><span className="chrome-first-tag">#{cardTags[0]}</span>
        {cardTags.length > 1 && <span className="chrome-tag-count">+{cardTags.length - 1}</span>}<ChromeIcon name="chevron" size={11} /></>}
      items={[...cardTags.map(tag => ({ label: `Find #${tag}`, run: () => onFind(tag) })), '-',
        ...cardTags.map(tag => ({ label: `Remove #${tag}`, run: () => onRemove(tag) }))]} />}
  </div>;
}

/**
 * Swift's Zettel row (researchIDRow): the Card ID box, then Continue and Branch, inline on the ribbon.
 * The ID saves on Return or when the box loses focus; with no ID yet, + assigns the next one.
 */
export function ZettelControls({ number, busy, onNumber, onAutoNumber, onBranch, onContinue, children }) {
  const [entry, setEntry] = useState(number ?? '');
  useEffect(() => setEntry(number ?? ''), [number]);
  const commit = () => { const value = entry.trim(); if (value && value !== number) void onNumber(value); else setEntry(number ?? ''); };
  return <div className="chrome-zettel-tools">
    <form onSubmit={event => { event.preventDefault(); commit(); }}>
      <input className="chrome-tag-box chrome-zettel-id" aria-label="Card ID" title="Edit the card ID; existing files are not automatically renamed."
        placeholder="Card ID" disabled={busy} value={entry} maxLength={100} onChange={event => setEntry(event.target.value)}
        onBlur={commit} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); setEntry(number ?? ''); event.currentTarget.blur(); } }} />
      {!number && !entry.trim() && <button type="button" className="chrome-icon-button" aria-label="Assign next Zettel ID" title="Assign next Zettel ID"
        disabled={busy} onClick={onAutoNumber}><ChromeIcon name="plus" size={14} /></button>}
    </form>
    <button type="button" className="chrome-zettel-action" disabled={busy} onClick={onContinue}
      aria-label="Continue Zettel" title="Continue: the next card at the same level (21 → 22, 21/1 → 21/2) ⌥⌘↓"><ChromeIcon name="continue" size={13} /><span>Continue</span></button>
    <button type="button" className="chrome-zettel-action" disabled={busy} onClick={onBranch}
      aria-label="Branch Zettel" title="Branch: one level deeper (21 → 21/1, 21/1 → 21/1a) ⌥⌘→"><ChromeIcon name="branch" size={13} /><span>Branch</span></button>
    {children && <div className="chrome-zettel-details">{children}</div>}
  </div>;
}

/**
 * The ribbon. First a switch that always says where you are: Cards, Manuscripts, Flashcards (it never changes
 * meaning; before 17 Dec the card types sat in the same row and, inside a manuscript, meant "back to cards").
 * Then, while a card is being edited, its type as a small menu, and the card's own controls.
 */
// flashcards: { open, toggle } while a vault is open.
export function CardTypeBar({ current, exposition = false, editingReference = false, onType, onExposition, flashcards = null, labels = true, children = null, trailing = null, titleRow = false }) {
  const place = flashcards?.open ? 'flashcards' : exposition ? 'manuscripts' : 'cards';
  const goTo = target => {
    if (target === place) return;
    if (place === 'flashcards') flashcards.toggle();
    if (target === 'flashcards') { flashcards.toggle(); return; }
    // Manuscripts toggles: from Cards it opens the last manuscript, from Manuscripts it returns to the cards.
    if ((target === 'manuscripts') !== exposition) onExposition();
  };
  const places = [
    { key: 'cards', title: 'Cards', icon: 'cards', help: 'Your cards' },
    { key: 'manuscripts', title: 'Exposition', icon: 'exposition', help: 'Write expositions' },
    ...(flashcards ? [{ key: 'flashcards', title: 'Flashcards', icon: 'flashcards', help: flashcards.due ? `${flashcards.due} to study today` : 'Review flashcards', due: flashcards.due }] : []),
  ];
  const type = CARD_TYPES.find(entry => entry.key === current);
  const showType = place !== 'flashcards' && (!exposition || editingReference) && type;
  return <div className="chrome-ribbon">
    <div className="chrome-types chrome-places" role="group" aria-label="Workspace">
      {places.map(entry => <button key={entry.key} type="button" className="chrome-type" aria-pressed={place === entry.key}
        aria-label={entry.title} title={entry.help} onClick={() => goTo(entry.key)}>
        <ChromeIcon name={entry.icon} size={15} />{labels && <span>{entry.title}</span>}{entry.due > 0 && !flashcards.open && <small className="chrome-due">{entry.due > 999 ? '999+' : entry.due}</small>}
      </button>)}
    </div>
    {showType && <ChromeMenu label={`Card type: ${type.title}`}
      trigger={<><ChromeIcon name={type.icon} size={14} /><span className="chrome-type-name">{type.title}</span><ChromeIcon name="chevron" size={10} /></>}
      items={CARD_TYPES.map(entry => ({ label: entry.title, checked: entry.key === current, run: () => onType(entry.key) }))} />}
    {!flashcards?.open && children}
    <span className="chrome-ribbon-spacer" data-window-drag={titleRow || undefined} />
    {trailing}
  </div>;
}

/**
 * Swift's status bar: notes folder menu, status, word count, Autosaved / Draft. The words come from
 * `text`, or from `getText()` re-read when `version` changes (so typing does not re-render the app).
 * `liveStatus` keeps the app's existing #status live region (its exact text) for assistive tech and tests.
 */
export function StatusBar({ location, breadcrumbs, locationItems = [], status = '', text = null, getText = null, version = '', saved = true, liveStatus = null, action = null, goal = null }) {
  const [words, setWords] = useState(null);
  useEffect(() => {
    const timer = setTimeout(() => setWords(wordCount(text ?? getText?.() ?? '')), words == null ? 0 : 300);
    return () => clearTimeout(timer);
  }, [text, version]); // eslint-disable-line react-hooks/exhaustive-deps
  return <footer className="chrome-status">
    {locationItems.length ? <ChromeMenu label={location} compact={Boolean(breadcrumbs)} icon="folder" items={locationItems} /> :
      <span className="chrome-status-location"><ChromeIcon name="folder" size={11} />{location}</span>}
    {breadcrumbs}
    <span className="chrome-status-message" aria-hidden={liveStatus != null || undefined} role={liveStatus == null ? 'status' : undefined}>{status}</span>
    {liveStatus != null && <span id="status" role="status" className="chrome-visually-hidden">{liveStatus}</span>}
    {action && <button type="button" className="chrome-status-action" disabled={action.disabled} onClick={action.run}>{action.label}</button>}
    {goal ? <button type="button" className="chrome-status-words chrome-status-goal" onClick={goal.open}
      title="Writing goals: this exposition and your daily target">
      {goal.manuscript ? `${formatWords(goal.words)} / ${formatWords(goal.manuscript)} words` : wordLabel(goal.words)}
      {goal.daily ? ` · ${formatWords(goal.today)} / ${formatWords(goal.daily)} today` : goal.today ? ` · ${formatWords(goal.today)} today` : ''}
    </button> : <span className="chrome-status-words">{wordLabel(words)}</span>}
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
export function TitleBar({ title = 'Notebauer', libraryVisible = true, onToggleLibrary, canBack = false, canForward = false, onBack, onForward,
  onSearch, arrangement, arrangements = [], onArrangement, writingOnly = false, onWritingOnly = null, cardActions = [], onPrint, printDisabled = false, zoom = 1, workspace, historyButton }) {
  const toggle = sidebarButton(libraryVisible);
  const bar = useRef(null);
  const mac = /Mac/i.test(navigator.platform);
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    if (!mac) return;
    // Full screen fills the display exactly; a zoomed window never covers the menu bar.
    const check = () => setFullscreen(Math.abs(window.outerWidth - screen.width) < 2 && Math.abs(window.outerHeight - screen.height) < 2);
    // macOS animates into and out of full screen, so look again once the window has settled.
    let timers = [];
    const later = () => { check(); timers.forEach(clearTimeout); timers = [250, 900].map(wait => setTimeout(check, wait)); };
    check();
    window.addEventListener('resize', later);
    return () => { window.removeEventListener('resize', later); timers.forEach(clearTimeout); };
  }, [mac]);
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
  }, [mac, zoom, fullscreen, Boolean(onSearch), Boolean(onArrangement), Boolean(onPrint), Boolean(workspace)]);
  // The Mac title bar is native-sized at every interface zoom (Wilbur, 17 Dec: at 115% its buttons filled
  // the 38-pt bar and Print touched its edges): CSS zoom undoes the page zoom for the bar alone. In full
  // screen there are no window buttons, so their gap goes.
  return <header ref={bar} className={`chrome-titlebar${workspace ? ' exposition-titlebar' : ''}`} data-fullscreen={fullscreen || undefined}
    style={mac ? { zoom: 1 / zoom, paddingLeft: fullscreen ? 14 : 84, ...(workspace ? { minHeight: 38, height: 'auto', flexBasis: 'auto', '--title-scale': 1 } : { height: 38, flexBasis: 38 }), '--title-leading-button': '20px', '--title-gap': '12px' } : undefined}
    data-mac-inset={mac || undefined}>
    {onToggleLibrary && <button type="button" className="chrome-title-button" title={`${toggle.help} (⌃⌘1)`} aria-label={toggle.help}
      aria-controls="card-library" aria-expanded={libraryVisible} onClick={onToggleLibrary}><ChromeIcon name={toggle.icon} /></button>}
    {historyButton}
    {workspace ?? <>
    <h1 className="chrome-title" data-window-drag>{title}</h1>
    <span className="chrome-history">
      <button type="button" className="chrome-title-button" title="Back to the previous card (⌘[)" aria-label="Back" disabled={!canBack} onClick={onBack}>
        <ChromeIcon name="back" /></button>
      <button type="button" className="chrome-title-button" title="Forward to the next visited card (⌘])" aria-label="Forward" disabled={!canForward} onClick={onForward}>
        <ChromeIcon name="forward" /></button>
    </span>
    <span className="chrome-title-spacer" data-window-drag />
    {onSearch && <button type="button" className="chrome-title-button" title="Go to a card (⌘O)" aria-label="Go to a card" onClick={onSearch}>
      <ChromeIcon name="search" /></button>}
    {onArrangement && <ChromeMenu label="Layout: move the Preview" icon={ARRANGEMENT_ICONS[arrangement] ?? 'previewRight'} bare iconSize={16}
      items={[...arrangements.map(([key, name]) => ({ label: name, checked: !writingOnly && key === arrangement, run: () => onArrangement(key) })),
        // No preview: only the card being written (Wilbur, 17 Dec: "a focused view of the cards").
        ...(onWritingOnly ? ['-', { label: 'Writing only · No preview', checked: writingOnly, run: () => onWritingOnly(!writingOnly) }] : [])]} />}
    {(typeof cardActions === 'function' || cardActions.length > 0) && <ChromeMenu label="Card actions" icon="more" bare iconSize={16} items={cardActions} />}
    {onPrint && <button type="button" className="chrome-print" title="Print or save a PDF (⌘P)" disabled={printDisabled} onClick={onPrint}>
      <ChromeIcon name="printerFill" size={15} /><span>Print</span></button>}
    </>}
  </header>;
}

export const SECTION_TYPE = 'application/x-notebauer-section';

/**
 * The chosen section's stack (Swift's stack beside the manuscript): open, drag into the text, or
 * remove. Drop cards (from the stack or the card list) on a card to put them before it, or on the
 * end zone to put them last (Swift's place).
 */
export function SectionStack({ section, cards, allCards, manuscriptPath, folders, groups, showColors, current, collapsed, toggle,
  jump, open, insert, cite, remove, unlink, add, addGroup, unlinkGroup, makeSection, context, moveSection, place = null,
  chooseCard, isChosen, printSelection, moveTargets, moveCard, textFor, progress = null, setGoal = null,
  used = new Map(), hideUsed = false, showUsed, showInWriting = null }) {
  const shown = hideUsed ? cards.filter(card => !used.has(card.id)) : cards;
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
  function cardMenu(event, card) {
    context(event, [
      ...(showInWriting && used.has(card.id) ? [['Show in Writing', () => showInWriting(card)]] : []),
      ['Open Beside', () => open(card)], ['Insert Passage', () => insert(card)], ['Cite Card', () => cite(card)],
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
        ...(add ? [['Add Card…', add]] : []), ...(addGroup ? [['Link Map Group…', addGroup]] : []),
        ...(setGoal ? [[progress?.goal ? 'Change Word Goal…' : 'Set Word Goal…', setGoal]] : []),
      ]) : undefined}>
      <button type="button" className="chrome-stack-tool" aria-expanded={!collapsed}
        aria-label={`${collapsed ? 'Expand' : 'Fold'} ${section.title}`} onClick={toggle}><ChromeIcon name={collapsed ? 'disclosure' : 'chevron'} size={13} /></button>
      <h3><button type="button" onClick={jump} title={moveSection ? 'Go to this section or drag to move it' : 'Go to this section'}
        draggable={moveSection ? true : undefined} onDragStart={moveSection ? event => {
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData(SECTION_TYPE, section.key);
        } : undefined}>{section.title}</button></h3>
      {progress && <button type="button" className="chrome-stack-words" data-met={progress.goal && progress.words >= progress.goal || undefined}
        title={progress.goal ? `${formatWords(progress.words)} of ${formatWords(progress.goal)} words (${Math.min(100, Math.round(100 * progress.words / progress.goal))}%). Click to change the goal.`
          : `${formatWords(progress.words)} words in this section. Click to set a goal.`}
        style={progress.goal ? { '--goal-progress': `${Math.min(100, 100 * progress.words / progress.goal)}%` } : undefined}
        disabled={!setGoal} onClick={setGoal ?? undefined}>{formatWords(progress.words)}{progress.goal ? ` / ${formatWords(progress.goal)}` : ''}</button>}
      {cards.length > 0 && <span className="chrome-outline-count" title={`${cards.length} card${cards.length === 1 ? '' : 's'} in this stack`}>{cards.length}</span>}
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
        <ChromeIcon name="mindmap" size={13} /><span title={group.title}>{group.title}</span>
        {unlinkGroup && <button type="button" className="chrome-stack-tool" onClick={() => unlinkGroup(group)}
          aria-label={`Unlink group ${group.title}`} title="Unlink map group"><ChromeIcon name="close" size={13} /></button>}
      </li>)}
    </ul>}
    {!collapsed && (cards.length ? <ul>
      {shown.map(card => {
        const passage = textFor?.(card.id) ?? card.preview;
        return <li key={card.id} className={target === card.id ? 'drop-before' : undefined} data-used={used.has(card.id) || undefined}
          onDragOver={event => over(event, card.id)} onDrop={event => drop(event, card.id)}>
          <button type="button" className="chrome-stack-card" title={card.id} draggable="true" aria-pressed={isChosen(card)}
            aria-description="Double-click or press Enter to open the card"
            onClick={event => chooseCard(event, card)} onDoubleClick={() => open(card)}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault();
                open(card);
              } else if (context && (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey))) cardMenu(event, card);
            }}
            onContextMenu={context ? event => cardMenu(event, card) : undefined}
            onDragStart={event => writeCardDrag(event.dataTransfer, [card.id], allCards, section.key, manuscriptPath)}>
            {showColors && card.color && <span className="card-label-mark" data-color={card.color} role="img" aria-label={`Colour label: ${card.color}`} />}
            <span className="chrome-stack-card-content">
              <span className="chrome-stack-card-title">{card.title}{used.has(card.id) && <span className="chrome-stack-used" role="img"
                aria-label="In the writing" title="In the writing"><ChromeIcon name="check" size={11} /></span>}</span>
              {passage && <span className="chrome-stack-card-excerpt">{passage}</span>}
            </span>
          </button>
          <button type="button" className="chrome-stack-tool" aria-label={`Insert ${card.title}`} title="Insert card text"
            onClick={() => insert(card)}><ChromeIcon name="exposition" size={14} /></button>
          <button type="button" className="chrome-stack-tool" aria-label={`Cite ${card.title}`} title="Cite card"
            onClick={() => cite(card)}><ChromeIcon name="quote" size={14} /></button>
          {remove && <button type="button" className="chrome-stack-tool" aria-label={`Remove ${card.title} from this stack`} title="Remove from this stack"
            onClick={() => remove(card)}><ChromeIcon name="close" size={13} /></button>}
        </li>;
      })}
      {shown.length < cards.length && <li><button type="button" className="chrome-stack-hidden" title="Show the used cards again"
        onClick={showUsed}>{cards.length - shown.length} in the writing</button></li>}
      {place && <li className={`chrome-stack-end${target === 'end' ? ' drop-before' : ''}`} aria-hidden="true"
        onDragOver={event => over(event, 'end')} onDrop={event => drop(event, null)} />}
    </ul> : <p className={target === 'end' ? 'drop-before' : undefined}
      onDragOver={event => over(event, 'end')} onDrop={event => drop(event, null)}>Drop cards here</p>)}
  </section>;
}

/** Settings ▸ General ▸ Sidebar icons: show or hide each icon and put them in order (the same layout
 * the rail's right-click menu and drag change). Settings stays, last. */
export function RailIconsSetting({ items, layout, onLayout }) {
  const all = [...items, { key: 'refresh', title: 'Refresh Notes', icon: 'refresh' }];
  const byKey = new Map(all.map(item => [item.key, item]));
  const shown = railLayout(layout, all.map(item => item.key));
  // Rows stay where they are when switched on or off (Wilbur, 17 Dec): they used to jump between the shown and
  // hidden groups, so the next row slid under the pointer and got the next click. A switched-on icon takes its
  // row's place among the shown ones.
  const [order, setOrder] = useState(() => [...shown, ...all.map(item => item.key).filter(key => !shown.includes(key))]);
  const rows = (() => {
    const known = order.filter(key => byKey.has(key));
    const full = [...known, ...all.map(item => item.key).filter(key => !known.includes(key))];
    const agrees = full.filter(key => shown.includes(key)).join() === shown.join();
    return agrees ? full : [...shown, ...full.filter(key => !shown.includes(key))]; // changed elsewhere (sidebar drag, Reset)
  })();
  const setShown = keys => onLayout(rows.filter(key => keys.includes(key)));
  const move = (key, step) => {
    const visible = rows.filter(k => shown.includes(k));
    const at = visible.indexOf(key), to = at + step;
    if (to < 0 || to >= visible.length) return;
    const next = [...rows], a = next.indexOf(key), b = next.indexOf(visible[to]);
    [next[a], next[b]] = [next[b], next[a]];
    setOrder(next);
    onLayout(next.filter(k => shown.includes(k)));
  };
  const row = (item, on, index) => <li key={item.key} className="rail-icons-row" data-on={on || undefined}>
    <ChromeIcon name={item.icon} size={15} />
    <span className="rail-icons-name">{item.title}</span>
    {on && <span className="rail-icons-order">
      <button type="button" className="chrome-icon-button" aria-label={`Move ${item.title} up`} disabled={index === 0} onClick={() => move(item.key, -1)}><span className="rail-icons-up"><ChromeIcon name="chevron" size={12} /></span></button>
      <button type="button" className="chrome-icon-button" aria-label={`Move ${item.title} down`} disabled={index === shown.length - 1} onClick={() => move(item.key, 1)}><ChromeIcon name="chevron" size={12} /></button>
    </span>}
    <input type="checkbox" role="switch" aria-label={`Show ${item.title}`} checked={on} disabled={on && shown.length === 1}
      onChange={() => { setOrder(rows); setShown(on ? shown.filter(key => key !== item.key) : [...shown, item.key]); }} />
  </li>;
  return <section className="rail-icons-setting"><h3 className="theme-library-heading">Sidebar icons
    <button type="button" className="link-button" onClick={() => { setOrder([]); onLayout(RAIL_DEFAULT); }}>Reset</button></h3>
    <p className="chrome-setting-note">Choose which icons sit above the card list, and their order. You can also drag them in the sidebar.</p>
    <ul className="rail-icons-list">
      {rows.map(key => byKey.get(key) && row(byKey.get(key), shown.includes(key), shown.indexOf(key)))}
      <li className="rail-icons-row" data-on><ChromeIcon name="settings" size={15} /><span className="rail-icons-name">Settings</span><small className="chrome-setting-note">Always shown</small></li>
    </ul>
  </section>;
}
