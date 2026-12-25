import React, { useEffect, useRef, useState } from 'react';
import { invoke } from './backend.js';
import { ChromeIcon, RailIconsSetting } from './app-layout.jsx';
import { cardSizes, themePositions } from './card-formatting.jsx';
import { accentColor, CARD_OVERFLOW, CARD_ROWS, COLOUR_MARKS, RESEARCH_CARDS, EXPOSITION_FONTS, EXPOSITION_SPACING, EXPOSITION_WIDTHS, NEW_CARD_TYPES, ZETTEL_ID_STYLES, ZOOM_OPTIONS } from './app-layout.js';
import { appearanceOptions, parseThemePack } from './appearance.js';
import { CommunityAddons, LibraryAddons, SnippetsSection, ThemesTab } from './theme-library.jsx';
import { parseCardAddon, readTemplateEdits, TEMPLATE_EDITS_KEY, templateBody } from './card-addons.js';
import { OFFICIAL_ADDONS } from './official-addons.js';
import { zoteroStyles } from './zotero-dialog.jsx';
import { readSelectionToolbar, SELECTION_TOOLBAR_KEY } from '../shared/selection-toolbar.mjs';

const tabs = [
  ['general', 'General', 'settings', 'appearance theme accent colour color interface zoom layout window updates version'],
  ['library', 'Library', 'showLibrary', 'sidebar icons rail inbox folder labels colour color research'],
  ['cards', 'Cards', 'cards', 'new type zettel id format overflow text outgrows template markdown'],
  ['editor', 'Editor', 'compose', 'typewriter typing centred centered selection toolbar formatting'],
  ['manuscripts', 'Exposition', 'exposition', 'writing workspace outline bar chapter font typeface line width paragraph spacing text size zoom'],
  ['reader', 'Reader & Zotero', 'bibliography', 'pdf ebook highlight card citation style research'],
  ['capture', 'Capture', 'bolt', 'quick shortcut hotkey clipper browser extension pairing code chrome firefox'],
  ['printing', 'Printing', 'printer', 'card size 3x5 4x6 paper preview output document page margins theme placement justify hyphenate grid dot links numbers typst typesetting'],
  ['vault', 'Vault & Backups', 'folder', 'files folder finder location snapshots history restore recovery'],
  ['themes', 'Themes', 'palette', 'appearance packs css snippets customize colors install import'],
  ['addons', 'Add-ons', 'plus', 'addons plugins community extensions commands templates install import calendar ' + OFFICIAL_ADDONS.map(addon => addon.name.toLowerCase()).join(' ')],
];
const margins = [[2, '2/8 in'], [3, '3/8 in'], [4, '4/8 in']];

const cardTypeTemplates = [
  { key: 'quick', title: 'New Quick card' },
  { key: 'research', title: 'New Research card' },
  { key: 'zettel', title: 'New Zettel' },
];

// Swift's Settings ▸ Capture ▸ Quick capture: the shortcut that opens the capture panel from any app.
const CAPTURE_SHORTCUTS = [['controlOptionSpace', '⌃⌥Space'], ['controlOptionN', '⌃⌥N'], ['controlOptionK', '⌃⌥K'], ['controlShiftSpace', '⌃⇧Space'], ['off', 'Off']];
function CaptureShortcutSetting() {
  const [state, setState] = useState(null);
  useEffect(() => {
    let active = true;
    invoke('capture_shortcut').then(value => { if (active) setState(value); }).catch(() => {});
    return () => { active = false; };
  }, []);
  if (!state) return null;
  return <section><h3>Quick capture</h3>
    <label className="chrome-setting"><span>Shortcut from any app</span>
      <select value={state.choice} onChange={event => void invoke('capture_shortcut', { choice: event.target.value }).then(setState)}>
        {CAPTURE_SHORTCUTS.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
      </select></label>
    {!state.available && <p className="chrome-setting-note" role="alert">Another app uses this shortcut. Choose a different one.</p>}
    <p className="chrome-setting-note">While Notebauer is running, use this shortcut in any app to start a Quick card. Press Return to save.</p>
  </section>;
}

// Updates (Sparkle-style): release builds check notebauer.com once a day; Check Now asks at once.
function UpdatesSetting() {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    invoke('updates').then(value => { if (active) setState(value); }).catch(() => {});
    return () => { active = false; };
  }, []);
  if (!state) return null;
  return <section><h3>Updates</h3>
    <label className="chrome-setting"><span>Check for updates automatically</span>
      <input type="checkbox" checked={state.auto} onChange={event => void invoke('updates', { op: 'auto', value: event.target.checked }).then(setState)} /></label>
    <div className="chrome-setting"><span>Version {state.version}</span>
      <button type="button" disabled={busy} onClick={async () => { setBusy(true); try { setState(await invoke('updates', { op: 'check' })); } finally { setBusy(false); } }}>
        {busy ? 'Checking…' : 'Check Now'}</button></div>
    <p className="chrome-setting-note">{state.release
      ? 'Once a day Notebauer asks notebauer.com for the newest version number. Nothing else is sent.'
      : 'This copy is a test build; it checks only when you choose Check Now.'}</p>
  </section>;
}

// Swift's Settings ▸ Vault & Backups ▸ Snapshots: a compressed copy of the vault each day, the last 30 kept.
const snapshotDate = (date, style) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined,
  style === 'complete' ? { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' } : { year: 'numeric', month: 'long', day: 'numeric' });
export function fileSize(bytes) {
  if (bytes < 1000) return `${bytes} bytes`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1000, unit = 0;
  while (value >= 1000 && unit < units.length - 1) { value /= 1000; unit++; }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}
function SnapshotsSetting({ vaultName, onBeforeRestore, onRestored }) {
  const [snapshots, setSnapshots] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const reload = () => invoke('snapshots_list').then(setSnapshots, error => { setSnapshots([]); setMessage(String(error)); });
  useEffect(() => { void reload(); }, []);
  async function take() {
    setBusy(true);
    setMessage('Saving a snapshot…');
    try { await invoke('snapshot_take'); setMessage('Snapshot saved.'); } catch (error) { setMessage(String(error)); }
    setBusy(false);
    void reload();
  }
  async function restore(snapshot) {
    if (!window.confirm(`Restore the vault as it was on ${snapshotDate(snapshot.date, 'long')}?\n\nYour current vault is moved aside first, to “${vaultName} (before restore …)” in the same folder, so nothing is lost.`)) return;
    if (!(await onBeforeRestore())) return;
    setBusy(true);
    try {
      const aside = await invoke('snapshot_restore', { name: snapshot.name });
      setMessage(`Restored. Your previous vault is at ${aside}.`);
    } catch (error) { setMessage(String(error)); }
    await onRestored();
    setBusy(false);
    void reload();
  }
  if (snapshots === null) return null;
  return <section className="chrome-snapshots"><h3>Snapshots</h3>
    {!snapshots.length && <p>No snapshots yet. The first is taken a few seconds after Notebauer opens, then once a day.</p>}
    {snapshots.map(snapshot => <div key={snapshot.name} className="chrome-setting chrome-snapshot">
      <span className="snapshot-date"><ChromeIcon name="clock" size={14} />{snapshotDate(snapshot.date, 'complete')}</span>
      <small>{fileSize(snapshot.bytes)}</small>
      <button type="button" disabled={busy} onClick={() => void restore(snapshot)}>Restore…</button>
      <button type="button" title="Show in Finder" aria-label={`Show the snapshot of ${snapshotDate(snapshot.date, 'long')}`} onClick={() => void invoke('snapshot_reveal', { name: snapshot.name })}>Show</button>
    </div>)}
    <div className="chrome-setting-actions">
      <button type="button" disabled={busy} onClick={() => void take()}>Take Snapshot Now</button>
      <span role="status" className="chrome-snapshot-message">{message}</span>
    </div>
    <p>Once a day Notebauer saves a compressed copy of the whole vault and keeps the last 30 days. Restore sets your current vault aside next to it first, so nothing is overwritten.</p>
  </section>;
}

function TemplateEditor({ templates }) {
  const [defaults, setDefaults] = useState(null);
  const [overrides, setOverrides] = useState(() => readTemplateEdits(localStorage));
  const [key, setKey] = useState('quick');
  const [draft, setDraft] = useState(null);
  const [notice, setNotice] = useState('');
  const choices = [...cardTypeTemplates, ...templates];
  const original = choices.find(template => template.key === key)?.markdown ?? defaults?.[key];
  const current = overrides[key] ?? original;

  useEffect(() => {
    let active = true;
    invoke('card_template_defaults').then(result => { if (active) setDefaults(result); })
      .catch(error => { if (active) setNotice(String(error)); });
    return () => { active = false; };
  }, []);

  function save(reset = false) {
    try {
      const next = { ...overrides };
      if (reset) delete next[key];
      else next[key] = templateBody(draft);
      localStorage.setItem(TEMPLATE_EDITS_KEY, JSON.stringify(next));
      setOverrides(next);
      setDraft(null);
      setNotice(reset ? 'Default template restored.' : 'Template saved.');
    } catch (error) { setNotice(error.message); }
  }

  return <section>
    <h3>Card templates</h3>
    <label className="chrome-setting"><span>Template</span>
      <select value={key} onChange={event => { setKey(event.target.value); setDraft(null); setNotice(''); }}>
        {choices.map(template => <option key={template.key} value={template.key}>{template.title}</option>)}
      </select>
    </label>
    <textarea aria-label="Template Markdown" className="chrome-template-body" spellCheck={false}
      disabled={current == null} value={draft ?? current ?? ''} onChange={event => { setDraft(event.target.value); setNotice(''); }} />
    <div className="chrome-setting-actions">
      <button type="button" disabled={draft == null && !Object.hasOwn(overrides, key)} onClick={() => save(true)}>Restore Template</button>
      <button type="button" className="primary" disabled={draft == null || draft === current} onClick={() => save()}>Save Template</button>
    </div>
    {notice && <p role="status">{notice}</p>}
  </section>;
}

function SelectionToolbarSettings() {
  const [options, setOptions] = useState(() => readSelectionToolbar(localStorage));
  function update(next) {
    if (next) localStorage.setItem(SELECTION_TOOLBAR_KEY, JSON.stringify(next));
    else localStorage.removeItem(SELECTION_TOOLBAR_KEY);
    setOptions(next ?? readSelectionToolbar(localStorage));
    window.dispatchEvent(new Event(SELECTION_TOOLBAR_KEY));
  }
  function move(index, offset) {
    const next = [...options];
    const target = index + offset;
    [next[index], next[target]] = [next[target], next[index]];
    update(next);
  }
  return <section>
    <h3>Selection toolbar</h3>
    <ol className="selection-toolbar-settings">
      {options.map(({ title, visible }, index) => <li key={title}>
        <label><input type="checkbox" checked={visible}
          onChange={event => update(options.map(item => item.title === title ? { title, visible: event.target.checked } : item))} />
          <span>{title}</span></label>
        <button type="button" aria-label={`Move ${title} up`} disabled={index === 0} onClick={() => move(index, -1)}>↑</button>
        <button type="button" aria-label={`Move ${title} down`} disabled={index === options.length - 1} onClick={() => move(index, 1)}>↓</button>
      </li>)}
    </ol>
    <div className="chrome-setting-actions">
      <button type="button" onClick={() => update(null)}>Restore Toolbar Defaults</button>
    </div>
  </section>;
}

function AccentSetting({ value, change }) {
  const [entry, setEntry] = useState(value);
  useEffect(() => setEntry(value), [value]);
  const defaultAccent = getComputedStyle(document.documentElement).getPropertyValue('--theme-accent').trim();
  const apply = () => {
    const accent = accentColor(entry.trim());
    if (accent || !entry.trim()) change(accent);
    else setEntry(value);
  };
  return <div className="chrome-setting">
    <label htmlFor="main-accent-picker">Accent color</label>
    <div className="chrome-accent-controls">
      <input id="main-accent-picker" type="color" value={value || accentColor(defaultAccent) || '#6b40c2'} onChange={event => change(event.target.value)} />
      <input type="text" aria-label="Accent color in hex" maxLength={7} placeholder={defaultAccent || '#6B40C2'} value={entry}
        onChange={event => setEntry(event.target.value)} onBlur={apply}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); apply(); } }} />
      <button type="button" disabled={!value} onClick={() => change('')}>Reset</button>
    </div>
  </div>;
}

function ImportList({ items, add, remove, parse, label }) {
  const picker = useRef(null);
  const [status, setStatus] = useState('');
  return <>
    <div className="chrome-setting-actions">
      <button type="button" onClick={() => picker.current.click()}>{label}</button>
      <input hidden ref={picker} type="file" accept=".json,application/json" onChange={async event => {
        const input = event.currentTarget;
        const file = input.files[0];
        input.value = '';
        if (!file) return;
        try {
          if (file.size > 128 * 1024) throw new Error('Choose a JSON file smaller than 128 KB.');
          const item = parse(JSON.parse(await file.text()));
          add(item);
          setStatus(`Imported ${item.name}.`);
        } catch (error) { setStatus(error.message); }
      }} />
    </div>
    {items.map(item => <div className="chrome-setting" key={item.id}>
      <span>{item.name}</span>
      <button type="button" aria-label={`Remove ${item.name}`} onClick={() => {
        remove(item.id);
        setStatus(`Removed ${item.name}.`);
      }}>Remove</button>
    </div>)}
    {status && <p role="status">{status}</p>}
  </>;
}

export default function SettingsDialog({ open, close, values, change, arrangements, vaultName, vaultPath, onChooseFolder, onShowFolder, revealLabel, onBeforeRestore, onRestored,
  themePacks, importPack, removePack, addons, templates, importAddon, removeAddon, clipperCode, changeClipper, showClipperExtension, zoteroPlugin, railChoices, railKeys, onRailKeys }) {
  const dialog = useRef(null);
  const [tab, setTab] = useState('general');
  const [query, setQuery] = useState('');
  const search = useRef(null);
  const words = query.trim().toLowerCase().split(/\s+/);
  const matches = tabs.filter(([, label, , terms]) => words.every(word => (label.toLowerCase() + ' ' + terms).includes(word)));
  const active = tabs.find(([id]) => id === tab);
  const choose = id => {
    setTab(id);
    setQuery('');
    requestAnimationFrame(() => document.getElementById('settings-tab-' + id)?.focus());
  };
  // Which version this is, on every tab (it was only a line inside General ▸ Updates).
  const [version, setVersion] = useState('');
  useEffect(() => {
    if (!open || version) return;
    invoke('updates').then(value => setVersion(value?.version ?? '')).catch(() => {});
  }, [open, version]);
  useEffect(() => {
    const node = dialog.current;
    if (open && !node.open) {
      node.showModal();
      // showModal focuses the first button (General), which then wore a focus ring while another tab was
      // chosen. The chosen tab takes focus instead, without a ring unless the keyboard moves it.
      document.getElementById(`settings-tab-${tab}`)?.focus({ focusVisible: false });
    }
    if (!open) {
      setQuery('');
      if (node.open) node.close();
    }
  }, [open]);

  const select = (key, label, options) => <label className="chrome-setting">
    <span>{label}</span>
    <select value={values[key]} onChange={event => change(key, event.target.value)}>
      {options.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
    </select>
  </label>;
  const toggle = (key, label) => <label className="chrome-setting"><span>{label}</span>
    <input type="checkbox" role="switch" checked={values[key]} onChange={event => change(key, event.target.checked)} />
  </label>;

  return <dialog ref={dialog} className="chrome-settings" aria-label="Settings" onClose={close} onCancel={close}
    style={{ zoom: 1 / values.zoom }} onKeyDown={event => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        event.stopPropagation();
        search.current.focus();
        search.current.select();
      } else if (event.key === 'Escape' && query) {
        event.preventDefault();
        setQuery('');
        search.current.focus();
      }
    }}>
    <aside className="settings-sidebar">
      <h2>Settings</h2>
      <label className="settings-search">
        <ChromeIcon name="search" size={15} />
        <input type="search" ref={search} placeholder="Search settings" aria-label="Search settings"
          value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => {
            if (event.key === 'Enter' && matches.length) choose(matches[0][0]);
            if (event.key === 'ArrowDown' && matches.length) {
              event.preventDefault();
              document.getElementById('settings-tab-' + matches[0][0])?.focus();
            }
          }} />
      </label>
      <div className="chrome-settings-tabs" role="tablist" aria-orientation="vertical" aria-label="Settings categories" onKeyDown={event => {
        const step = ['ArrowDown', 'ArrowRight'].includes(event.key) ? 1 : ['ArrowUp', 'ArrowLeft'].includes(event.key) ? -1 : 0;
        if (!step) return;
        event.preventDefault();
        const index = matches.findIndex(([id]) => event.target.id === 'settings-tab-' + id);
        const next = matches[(index + step + matches.length) % matches.length][0];
        if (query) document.getElementById('settings-tab-' + next)?.focus();
        else choose(next);
      }}>
        {matches.map(([id, label, icon], index) => <button key={id} id={'settings-tab-' + id} type="button" role="tab"
          aria-selected={tab === id} aria-controls="settings-panel" tabIndex={(query ? index === 0 : tab === id) ? 0 : -1} onClick={() => choose(id)}>
          <ChromeIcon name={icon} size={17} /><span>{label}</span>
        </button>)}
      </div>
      {!matches.length && <p role="status">No matching settings. Try a different word.</p>}
    </aside>
    <div key={tab} className="chrome-settings-panel" id="settings-panel" role="tabpanel" aria-label={active[1]}>
      <h2>{active[1]}</h2>
      {tab === 'general' && <>
        <section><h3>Display</h3>
          {select('appearance', 'Appearance', appearanceOptions(themePacks))}
          <AccentSetting value={values.accent} change={value => change('accent', value)} />
          {select('zoom', 'Interface zoom', ZOOM_OPTIONS)}
          {select('arrangement', 'Window layout', arrangements)}
        </section>
        <UpdatesSetting />
      </>}
      {tab === 'library' && <>
        <section><h3>Card List</h3>
          {select('cardRows', 'Each card shows', CARD_ROWS)}
        </section>
        <section><h3>Labels and Inbox</h3>
          {select('colourMark', 'Card colour label style', COLOUR_MARKS)}
          {toggle('researchColors', 'Show colour labels in Research')}
          {toggle('inbox', 'Show Inbox (cards not yet linked, tagged or on a board)')}
        </section>
        {railChoices && <RailIconsSetting items={railChoices} layout={railKeys} onLayout={onRailKeys} />}
      </>}
      {tab === 'cards' && <>
        <section><h3>Card types</h3>
          {select('newCardType', 'New card type', NEW_CARD_TYPES)}
          {select('zettelIdStyle', 'Zettel ID format', ZETTEL_ID_STYLES)}
          {select('cardOverflow', 'When text outgrows the card', CARD_OVERFLOW)}
        </section>
        {open && <TemplateEditor templates={templates} />}
      </>}
      {tab === 'editor' && <>
        <section><h3>Typing</h3>
          {toggle('typewriter', 'Keep the current line centred (typewriter mode)')}
        </section>
        {open && <SelectionToolbarSettings />}
      </>}
      {tab === 'reader' && <>
        <section><h3>Highlights</h3>{select('highlightCard', 'Cards from highlights', [['quick', 'Quick card'], ['research', 'Research card'], ['zettel', 'Numbered card']])}</section>
        <section><h3>Zotero</h3>{select('zoteroStyle', 'Citation style', zoteroStyles)}
          {values.highlightsOn && toggle('highlightsButton', 'Show the Highlights button above cards')}
          {zoteroPlugin && <>
            <div className="chrome-setting"><span>Make cards from Zotero</span>
              {zoteroPlugin.connected ? <span role="status">Connected</span>
                : <button type="button" onClick={() => void zoteroPlugin.show()}>Show Zotero Plugin</button>}</div>
            {!zoteroPlugin.connected && <p>In Zotero, choose Tools → Plugins and drag “Notebauer for Zotero” onto that window. Then select text in a PDF and click Make Card.</p>}
          </>}
        </section>
      </>}
      {tab === 'capture' && <>
        <CaptureShortcutSetting />
        <section><h3>Browser Clipper</h3>
          <label className="chrome-setting"><span>Accept clips from a paired browser</span>
            <input type="checkbox" role="switch" checked={Boolean(clipperCode)} onChange={event => void changeClipper(event.target.checked)} /></label>
          {clipperCode && <label className="chrome-setting"><span>Pairing code</span>
            <input type="text" readOnly value={clipperCode} onFocus={event => event.currentTarget.select()} /></label>}
          <details><summary>How to connect your browser</summary>
            <p>In Chrome, Edge, Brave or Arc, open Extensions, enable Developer mode and use Load unpacked to select the chromium folder.</p>
            <p>In Firefox, open about:debugging and load the extension from the firefox folder.</p>
            <p>Enable browser clips above, then click the Notebauer button in the browser and paste the pairing code.</p>
          </details>
          {showClipperExtension && <div className="chrome-setting"><span>Browser extension</span>
            <button type="button" onClick={() => void showClipperExtension()}>Show Extension Folder</button></div>}
        </section>
      </>}
      {tab === 'printing' && <>
        <section><h3>Preview and output</h3>
          {select('output', 'Page format', [['card', 'Index Card'], ['document', 'Document']])}
          {select('cardSize', 'Card size', cardSizes)}
          {toggle('dotGrid', 'Dot grid on cards')}
        </section>
        <section><h3>Text on cards</h3>
          {select('margin', 'Margins', margins)}
          {select('themeHeader', 'Theme placement', themePositions)}
          {toggle('justify', 'Justify text')}
          {toggle('hyphenate', 'Hyphenate words')}
        </section>
        <section><h3>Links</h3>{toggle('linkNumbers', 'Print card numbers after links')}</section>
        <section><h3>Typesetting</h3><div className="chrome-setting"><span>Engine</span><span>Typst</span></div></section>
      </>}
      {tab === 'manuscripts' && <section><h3>Navigation</h3>
        {toggle('manuscriptOutlineBar', 'Show outline bar above the exposition')}
        {select('researchCards', 'Research cards show', RESEARCH_CARDS)}
        <p>The Research outline stays available when this is off.</p>
      </section>}
      {tab === 'manuscripts' && <section><h3>Writing area</h3>
        {select('expositionFont', 'Typeface', EXPOSITION_FONTS)}
        {select('expositionWidth', 'Line width', EXPOSITION_WIDTHS)}
        {select('expositionSpacing', 'Paragraph spacing', EXPOSITION_SPACING)}
        {select('expositionTextSize', 'Text size', ZOOM_OPTIONS)}
        <p>While writing an exposition, zoom shortcuts change the text size.</p>
      </section>}
      {tab === 'vault' && <section><h3>Vault</h3>
        <div className="chrome-setting"><span>Vault folder</span><strong title={vaultPath}>{vaultPath || vaultName || 'None chosen'}</strong></div>
        <div className="chrome-setting-actions">
          {onShowFolder && <button type="button" onClick={onShowFolder}>{revealLabel}</button>}
          <button type="button" onClick={onChooseFolder}>Choose Vault…</button>
        </div>
      </section>}
      {tab === 'vault' && vaultPath && onRestored && <SnapshotsSetting vaultName={vaultName} onBeforeRestore={onBeforeRestore} onRestored={onRestored} />}
      {tab === 'themes' && <>
        <ThemesTab appearance={values.appearance} use={id => change('appearance', id)} />
        {vaultPath && <SnippetsSection appearance={values.appearance} />}
        {themePacks.length > 0 && <section><h3>Theme packs (from the 2.0 beta)</h3>
          <ImportList items={themePacks} add={importPack} remove={removePack} parse={parseThemePack} label="Import Theme Pack…" />
        </section>}
      </>}
      {tab === 'addons' && <section>
        <LibraryAddons />
        {/* Remounted on every opening, so it reads the vault's add-ons and the Library afresh. */}
        {vaultPath && open && <CommunityAddons />}
        <h3>Card template add-ons</h3>
        <ImportList items={addons} add={importAddon} remove={removeAddon} parse={parseCardAddon} label="Import Card Add-on…" />
      </section>}
    </div>
    <footer>{version && <span className="chrome-settings-version">Notebauer {version}</span>}
      <button className="primary" type="button" onClick={close}>Done</button></footer>
  </dialog>;
}
