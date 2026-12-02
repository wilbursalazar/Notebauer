import React, { useEffect, useRef, useState } from 'react';
import { ChromeIcon } from './app-layout.jsx';
import { themePositions } from './card-formatting.jsx';
import { accentColor, COLOUR_MARKS, EXPOSITION_FONTS, EXPOSITION_SPACING, EXPOSITION_WIDTHS, NEW_CARD_TYPES, ZETTEL_ID_STYLES, ZOOM_OPTIONS } from './app-layout.js';
import { appearanceOptions, parseThemePack } from './appearance.js';
import { parseCardAddon } from './card-addons.js';
import { zoteroStyles } from './zotero-dialog.jsx';

const tabs = [['General', 'settings'], ['Cards', 'cards'], ['Workspaces', 'workspaces'], ['Folders', 'folder'], ['Themes', 'tag'], ['Add-ons', 'plus']];
const margins = [[2, '2/8 in'], [3, '3/8 in'], [4, '4/8 in']];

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

export default function SettingsDialog({ open, close, values, change, arrangements, vaultName, vaultPath, onChooseFolder, onShowFolder, revealLabel,
  themePacks, importPack, removePack, addons, importAddon, removeAddon, clipperCode, changeClipper }) {
  const dialog = useRef(null);
  const [tab, setTab] = useState(0);
  useEffect(() => {
    const node = dialog.current;
    if (open && !node.open) node.showModal();
    if (!open && node.open) node.close();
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
    style={{ zoom: 1 / values.zoom }}>
    <div className="chrome-settings-tabs" role="tablist" aria-label="Settings categories" onKeyDown={event => {
      const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (!step) return;
      event.preventDefault();
      const next = (tab + step + tabs.length) % tabs.length;
      setTab(next);
      event.currentTarget.children[next].focus();
    }}>
      {tabs.map(([label, icon], index) => <button key={label} id={`settings-tab-${index}`} type="button" role="tab"
        aria-selected={tab === index} aria-controls="settings-panel" tabIndex={tab === index ? 0 : -1} onClick={() => setTab(index)}>
        <ChromeIcon name={icon} size={20} /><span>{label}</span>
      </button>)}
    </div>
    <div key={tab} className="chrome-settings-panel" id="settings-panel" role="tabpanel" aria-labelledby={`settings-tab-${tab}`}>
      {tab === 0 && <>
        <section><h3>Appearance</h3>
          {select('appearance', 'Appearance', appearanceOptions(themePacks))}
          <AccentSetting value={values.accent} change={value => change('accent', value)} />
          {select('output', 'Card preview and output', [['card', 'Index Card'], ['document', 'Document']])}
          {toggle('dotGrid', 'Dot grid on cards')}
          {select('zoom', 'Interface zoom', ZOOM_OPTIONS)}
        </section>
        <section><h3>Zotero</h3>{select('zoteroStyle', 'Citation style', zoteroStyles)}</section>
        <section><h3>Browser Clipper</h3>
          <label className="chrome-setting"><span>Accept clips from a paired browser</span>
            <input type="checkbox" role="switch" checked={Boolean(clipperCode)} onChange={event => void changeClipper(event.target.checked)} /></label>
          {clipperCode && <label className="chrome-setting"><span>Pairing code</span>
            <input type="text" readOnly value={clipperCode} onFocus={event => event.currentTarget.select()} /></label>}
        </section>
        <section><h3>Text on cards</h3>
          {select('margin', 'Margins', margins)}
          {select('themeHeader', 'Theme placement', themePositions)}
          {toggle('justify', 'Justify text')}
          {toggle('hyphenate', 'Hyphenate words')}
        </section>
        <section><h3>Typesetting</h3><div className="chrome-setting"><span>Engine</span><span>Typst</span></div></section>
      </>}
      {tab === 1 && <>
        <section><h3>Card types</h3>
          {select('newCardType', 'New card type', NEW_CARD_TYPES)}
          {select('zettelIdStyle', 'Zettel ID format', ZETTEL_ID_STYLES)}
        </section>
        <section><h3>Library</h3>
          {select('colourMark', 'Card colour label style', COLOUR_MARKS)}
          {toggle('researchColors', 'Show colour labels in Research')}
        </section>
        <section><h3>Editor</h3>
          {toggle('typewriter', 'Typewriter mode: keep the line you’re typing centred')}
          {select('arrangement', 'Window layout', arrangements)}
        </section>
        <section><h3>Reader</h3>{select('highlightCard', 'Cards from highlights', [['quick', 'Quick card'], ['research', 'Research card'], ['zettel', 'Numbered card']])}</section>
        <section><h3>Links</h3>{toggle('linkNumbers', 'Print card numbers after links')}</section>
      </>}
      {tab === 2 && <section><h3>Exposition</h3>
        {select('expositionFont', 'Typeface', EXPOSITION_FONTS)}
        {select('expositionWidth', 'Line width', EXPOSITION_WIDTHS)}
        {select('expositionSpacing', 'Paragraph spacing', EXPOSITION_SPACING)}
        {select('expositionTextSize', 'Text size', ZOOM_OPTIONS)}
        <p>While writing in Exposition, zoom shortcuts change the text size.</p>
      </section>}
      {tab === 3 && <section><h3>Vault</h3>
        <div className="chrome-setting"><span>Vault folder</span><strong title={vaultPath}>{vaultPath || vaultName || 'None chosen'}</strong></div>
        <div className="chrome-setting-actions">
          {onShowFolder && <button type="button" onClick={onShowFolder}>{revealLabel}</button>}
          <button type="button" onClick={onChooseFolder}>Choose…</button>
        </div>
      </section>}
      {tab === 4 && <section><h3>Appearance</h3>
        {select('appearance', 'Theme', appearanceOptions(themePacks))}
        <ImportList items={themePacks} add={importPack} remove={removePack} parse={parseThemePack} label="Import Theme Pack…" />
      </section>}
      {tab === 5 && <section><h3>Card template add-ons</h3>
        <ImportList items={addons} add={importAddon} remove={removeAddon} parse={parseCardAddon} label="Import Card Add-on…" />
      </section>}
    </div>
    <footer><button className="primary" type="button" onClick={close}>Done</button></footer>
  </dialog>;
}
