// Settings ▸ Themes and ▸ Add-ons as Swift has them (LibrarySettings.swift): installed themes, the
// notebauer Library's themes (Install / Update / Included), sharing a theme as a file; official add-ons
// and shared decks listed from the Library.
import { newerAddon, readAddonFolder } from '@notebauer/core/addon-catalog.ts';
import { OFFICIAL_ADDONS, setAddonOn, useAddonOn } from './official-addons.js';
import React, { useEffect, useRef, useState } from 'react';
import { invoke, listen } from './backend.js';
import { readInstalledThemes } from './theme-store.js';
import { resolveAppearance } from './appearance.js';

let cached = null; // the catalog, loaded once per session (Swift's LibraryModel.shared)

function useLibrary() {
  const [state, setState] = useState(() => ({ catalog: cached, loading: !cached, problem: '' }));
  const load = async force => {
    if (cached && !force) return;
    setState(current => ({ ...current, loading: true, problem: '' }));
    try { cached = await invoke('library_catalog'); setState({ catalog: cached, loading: false, problem: '' }); }
    catch (error) { setState(current => ({ ...current, loading: false, problem: String(error.message ?? error).replace(/^Error: /, '') })); }
  };
  useEffect(() => { void load(false); }, []);
  return [state, load];
}

function Swatch({ colors }) {
  return <span className="theme-swatch" aria-hidden="true" style={{ background: `linear-gradient(135deg, ${colors.background}, ${colors.gradientEnd})`, color: colors.text }}>
    <i style={{ background: colors.accent }} />Aa</span>;
}

function ThemeRow({ theme, children }) {
  return <div className="chrome-setting theme-row">
    <Swatch colors={theme.colors} />
    <span className="theme-row-text"><span className="theme-row-name"><strong>{theme.name}</strong><small className="theme-tone">{theme.appearance === 'dark' ? 'Dark' : 'Light'}</small></span>
      <small>by {theme.author}</small>{theme.description && <small>{theme.description}</small>}</span>
    <span className="theme-row-actions">{children}</span>
  </div>;
}

export function ThemesTab({ appearance, use }) {
  const [library, load] = useLibrary();
  const [installed, setInstalled] = useState(() => readInstalledThemes(localStorage));
  const [installing, setInstalling] = useState(null);
  const [message, setMessage] = useState('');
  const picker = useRef(null);
  const current = resolveAppearance(appearance, [], installed);
  const refresh = () => setInstalled(readInstalledThemes(localStorage));
  useEffect(() => {
    const stop = listen('themes-changed', refresh);
    return () => { void Promise.resolve(stop).then(off => off?.()); };
  }, []);
  const attempt = async (action, done) => {
    try { const result = await action(); refresh(); if (done) setMessage(done(result)); }
    catch (error) { setMessage(String(error.message ?? error).replace(/^Error: /, '')); }
  };
  return <section>
    <div className="chrome-setting-actions">
      <button type="button" onClick={() => picker.current.click()}>Install from File…</button>
      <input hidden ref={picker} type="file" accept=".notebauer-theme,.json,application/json" onChange={async event => {
        const file = event.currentTarget.files[0];
        event.currentTarget.value = '';
        if (file) await attempt(async () => invoke('install_theme_file', { text: await file.text() }), theme => `Installed ${theme.name}.`);
      }} />
      <button type="button" title="Save the theme you're using as a file you can edit and share"
        onClick={() => attempt(() => invoke('export_theme', { appearance }), saved => (saved ? 'Exported the theme.' : ''))}
        disabled={current === 'system'}>Export Current Theme…</button>
      <button type="button" title="Design a theme on notebauer.com with live previews, then share it in the Library"
        onClick={() => invoke('open_external_card_link', { value: 'https://notebauer.com/theme-maker.html' }).catch(() => {})}>Make a Theme</button>
    </div>
    <h3 className="theme-library-heading">Installed
      <button type="button" className="link-button" title="Themes are .notebauer-theme files in your vault's Notebauer ▸ Themes folder"
        onClick={() => attempt(() => invoke('themes_open_folder'))}>Open Themes Folder</button></h3>
    {!installed.length && <p className="chrome-setting-note">Themes you install appear here and in Settings ▸ General ▸ Appearance. They are kept in your vault's Notebauer ▸ Themes folder.</p>}
    {installed.map(theme => <ThemeRow key={theme.id} theme={theme}>
      {current === theme.id ? <span className="chrome-setting-note">In use</span> : <button type="button" onClick={() => use(theme.id)}>Use</button>}
      <button type="button" onClick={() => attempt(() => invoke('remove_theme', { id: theme.id }), () => `Removed ${theme.name}.`)}>Remove</button>
    </ThemeRow>)}
    <h3 className="theme-library-heading">notebauer Library
      <button type="button" className="link-button" onClick={() => load(true)}>Refresh</button>
      <button type="button" className="link-button" onClick={() => invoke('open_external_card_link', { value: 'https://notebauer.com/library.html' }).catch(() => {})}>Open Website</button></h3>
    {library.loading && <p className="chrome-setting-note">Loading the Library…</p>}
    {library.catalog?.themes.map(entry => {
      const own = installed.find(theme => theme.id === entry.theme.id);
      return <ThemeRow key={entry.theme.id} theme={entry.theme}>
        {entry.builtIn ? <span className="chrome-setting-note">Included</span>
          : installing === entry.theme.id ? <span className="chrome-setting-note">Installing…</span>
          : own && own.version === entry.theme.version ? <span className="chrome-setting-note">Installed</span>
          : <button type="button" onClick={async () => {
            setInstalling(entry.theme.id);
            await attempt(() => invoke('library_install_theme', { entry }), theme => `Installed ${theme.name}. Choose it in Settings ▸ General ▸ Appearance, or press Use.`);
            setInstalling(null);
          }}>{own ? 'Update' : 'Install'}</button>}
      </ThemeRow>;
    })}
    <p className="chrome-setting-note" role="status">{library.problem ? `⚠︎ ${library.problem}` : message
      || 'Anyone can share a theme: export one or make one on notebauer.com, then submit it to the Library.'}</p>
  </section>;
}

/** Official add-ons and shared decks, as the Library lists them (Swift's AddonsLibraryTab). */
function OfficialAddonRow({ addon }) {
  const on = useAddonOn(addon.id);
  return <label className="chrome-setting theme-row">
    <span className="theme-row-text"><strong>{addon.name}</strong><small>{addon.summary}</small></span>
    <input type="checkbox" role="switch" aria-label={`Use ${addon.name}`} checked={on} onChange={event => setAddonOn(addon.id, event.target.checked)} />
  </label>;
}

export function LibraryAddons() {
  const [library] = useLibrary();
  return <>
    <h3>Official add-ons</h3>
    <p className="chrome-setting-note">Add-ons are features made by notebauer that stay out of the way until you switch them on. Shared decks and themes come from anyone.</p>
    {OFFICIAL_ADDONS.map(addon => <OfficialAddonRow key={addon.id} addon={addon} />)}
    {library.catalog?.addons.filter(addon => !OFFICIAL_ADDONS.some(item => item.id === addon.id)).map(addon => <div className="chrome-setting theme-row" key={addon.id}>
      <span className="theme-row-text"><strong>{addon.name}</strong><small>{addon.summary}</small></span>
      <small className="theme-tone">{addon.status === 'available' ? 'Included' : 'In development'}</small>
    </div>)}
    <h3>Shared decks</h3>
    {library.catalog?.decks.length
      ? <>{library.catalog.decks.map(deck => <div className="chrome-setting theme-row" key={deck.id}>
        <span className="theme-row-text"><strong>{deck.name}</strong><small>{deck.cards} cards · by {deck.author}</small></span></div>)}
        <p className="chrome-setting-note">Decks install once the Flashcards add-on is ready.</p></>
      : <p className="chrome-setting-note">Shared study decks arrive with the Flashcards add-on.</p>}
    {library.problem && <p className="chrome-setting-note" role="status">⚠︎ {library.problem}</p>}
  </>;
}

/** Settings ▸ Themes ▸ CSS snippets: the vault's Notebauer/Snippets, each switched on or off. */
export function SnippetsSection({ appearance }) {
  const [snippets, setSnippets] = useState(null);
  const [themed, setThemed] = useState([]);
  const [message, setMessage] = useState('');
  const load = async () => {
    try { setSnippets(await invoke('snippets_list')); setThemed(await invoke('theme_snippets_list')); }
    catch (error) { setMessage(String(error.message ?? error).replace(/^Error: /, '')); setSnippets([]); }
  };
  const toggleThemed = async (entry, on) => {
    try { await invoke('theme_snippet_enable', { key: entry.key, on }); await load(); }
    catch (error) { setMessage(String(error.message ?? error).replace(/^Error: /, '')); }
  };
  // The chosen theme's snippets first; each theme's switches sit under its name.
  const groups = [...new Set(themed.map(entry => entry.theme))]
    .sort((a, b) => (b === appearance) - (a === appearance))
    .map(theme => ({ theme, name: themed.find(entry => entry.theme === theme).themeName, entries: themed.filter(entry => entry.theme === theme) }));
  useEffect(() => { void load(); }, []);
  const toggle = async (snippet, on) => {
    try {
      await invoke('snippet_enable', { name: snippet.name, on });
      await load();
    } catch (error) { setMessage(String(error.message ?? error).replace(/^Error: /, '')); }
  };
  return <><section>
    <h3 className="theme-library-heading">Theme snippets</h3>
    <p className="chrome-setting-note">These come with their theme and show only while it is your theme.</p>
    {groups.map(group => <div key={group.theme} className="theme-snippet-group">
      <h4>{group.name}{group.theme === appearance && <small> · in use</small>}</h4>
      {group.entries.map(entry => <label className="chrome-setting" key={entry.key}>
        <span className="theme-row-text"><strong>{entry.name}</strong>{entry.description && <small>{entry.description}</small>}</span>
        <input type="checkbox" role="switch" aria-label={`Use ${group.name} ${entry.name}`} checked={entry.enabled} onChange={event => toggleThemed(entry, event.target.checked)} />
      </label>)}
    </div>)}
  </section>
  <section>
    <h3 className="theme-library-heading">CSS snippets
      <button type="button" className="link-button" onClick={async () => { await load(); await invoke('snippets_reload'); setMessage('Reloaded the snippets.'); }}>Reload</button>
      <button type="button" className="link-button" onClick={() => invoke('snippets_open_folder').then(load, error => setMessage(String(error.message ?? error)))}>Open Snippets Folder</button></h3>
    {snippets && !snippets.length && <p className="chrome-setting-note">Put .css files in your vault's Notebauer ▸ Snippets folder to restyle notebauer; switch each on here.</p>}
    {snippets?.map(snippet => <label className="chrome-setting" key={snippet.name}>
      <span className="theme-row-text"><strong>{snippet.name}</strong>{snippet.problem && <small>{snippet.problem}</small>}</span>
      <input type="checkbox" role="switch" aria-label={`Use ${snippet.name}`} checked={snippet.enabled} disabled={Boolean(snippet.problem)} onChange={event => toggle(snippet, event.target.checked)} />
    </label>)}
    {message && <p className="chrome-setting-note" role="status">{message}</p>}
  </section></>;
}

function AddonPermissions({ manifest }) {
  return <>
    {manifest.permissions?.files && <small>Files you choose: {manifest.permissions.files.map(action => ({
      openCsv: 'open CSV', saveCsv: 'save CSV', openXlsx: 'open Excel', saveXlsx: 'save Excel', openDocument: 'import with Pandoc', saveDocument: 'export with Pandoc',
    })[action]).join(', ')}</small>}
    {manifest.permissions?.network?.length > 0 && <small>Requested network hosts: {manifest.permissions.network.join(', ')}</small>}
    {manifest.permissions?.credential === 'notion' && <small>Can request individual Notion pages with your saved token.</small>}
    {manifest.permissions?.credential === 'readwise' && <small>Can request private Readwise exports with your saved token.</small>}
    {manifest.permissions?.credential === 'instapaper' && <small>Can request private Instapaper bookmarks with your saved token.</small>}
  </>;
}

function AddonBrowser({ installed, reload, close, folder, vaultKey }) {
  const dialog = useRef(null);
  const [catalog, setCatalog] = useState(folder ? [folder.release] : null);
  const [busy, setBusy] = useState(!folder);
  const [message, setMessage] = useState('');
  const refresh = async () => {
    setBusy(true);
    setMessage('');
    try { setCatalog(await invoke('addon_catalog')); }
    catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    dialog.current.showModal();
    if (!folder) void refresh();
  }, []);
  const install = async (release, previous) => {
    setBusy(true);
    setMessage('');
    try {
      await invoke('addon_install', { release, previous, localCode: folder?.code, vaultKey });
      await reload();
      setMessage(`Installed ${release.manifest.name}. Turn it on in Add-ons when ready.`);
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  };
  return <dialog ref={dialog} className="reference-subject-dialog" aria-label={folder ? 'Review local add-on' : 'Browse add-ons'}
    onCancel={event => { event.stopPropagation(); if (busy) event.preventDefault(); }}
    onClose={event => { event.stopPropagation(); close(); }}>
    <h2>{folder ? 'Review local add-on' : 'Browse add-ons'}</h2>
    <p className="chrome-setting-note">{folder ? 'Only install local code you trust.' : 'From notebauer.com.'} Add-ons can read and edit cards when enabled. Switch an add-on off before updating it.</p>
    {catalog?.map(release => {
      const { manifest } = release;
      const local = installed.find(item => item.manifest.id === manifest.id);
      const update = local && newerAddon(manifest.version, local.manifest.version);
      return <div key={manifest.id} className="chrome-setting">
        <span className="theme-row-text"><strong>{manifest.name} · {manifest.version}</strong>
          {folder && <small>{manifest.id} · API {manifest.apiVersion}</small>}
          <small>{manifest.description}</small>
          <AddonPermissions manifest={manifest} />
        </span>
        {local && !update ? <small>Installed</small> :
          <button type="button" disabled={busy || local?.enabled} onClick={() => install(release, local?.manifest.version ?? null)}>
            {update ? 'Update' : 'Install'}
          </button>}
      </div>;
    })}
    <p role="status" className="chrome-setting-note">{busy ? 'Working…' : message || (catalog?.length === 0 ? 'No add-ons available.' : '')}</p>
    <footer>
      {!folder && <button type="button" disabled={busy} onClick={refresh}>Check for updates</button>}
      <button type="button" disabled={busy} onClick={() => dialog.current.close()}>Done</button>
    </footer>
  </dialog>;
}

/** Settings ▸ Add-ons: the vault's community add-ons, off until the person turns them on. */
export function CommunityAddons() {
  const [browsing, setBrowsing] = useState(null);
  const picker = useRef(null);
  const [state, setState] = useState(null);
  const [message, setMessage] = useState('');
  const [removing, setRemoving] = useState(null);
  const fail = error => setMessage(String(error?.message ?? error).replace(/^Error: /, ''));
  const load = async () => { try { setState(await invoke('addons_state')); } catch (error) { fail(error); } };
  useEffect(() => { void load(); }, []);
  const act = async (command, args, done) => {
    try { await invoke(command, args); await load(); if (done) setMessage(done); } catch (error) { fail(error); }
  };
  return <section>
    {browsing && state && <AddonBrowser installed={state.addons} reload={load} folder={browsing.folder} vaultKey={browsing.vaultKey} close={() => setBrowsing(null)} />}
    <h3 className="theme-library-heading">Community add-ons
      <button type="button" className="link-button" disabled={!state} onClick={() => setBrowsing({ vaultKey: state.vaultKey })}>Browse</button>
      <button type="button" className="link-button" disabled={!state} onClick={() => picker.current.click()}>Install from folder…</button>
      <input hidden type="file" webkitdirectory="" ref={picker} onChange={async event => {
        const files = Array.from(event.currentTarget.files);
        event.currentTarget.value = '';
        if (!files.length) return;
        setMessage('');
        try { setBrowsing({ folder: await readAddonFolder(files), vaultKey: state.vaultKey }); }
        catch (error) { fail(error); }
      }} />
      <button type="button" className="link-button" onClick={() => act('addons_reload', {}, 'Reloaded the add-ons.')}>Reload</button>
      <button type="button" className="link-button" onClick={() => act('addons_open_folder', {})}>Open Add-ons Folder</button></h3>
    <label className="chrome-setting">
      <span className="theme-row-text"><strong>Turn on community add-ons</strong>
        <small>Add-ons are code written by others. They can read and write cards and keep their own settings. Network requests to declared hosts require your approval.</small></span>
      <input type="checkbox" role="switch" aria-label="Turn on community add-ons" checked={Boolean(state?.allowed)} onChange={event => act('addons_allow', { on: event.target.checked })} />
    </label>
    {state && !state.addons.length && <p className="chrome-setting-note">Put each add-on in its own folder in your vault's Notebauer ▸ Add-ons folder (a manifest.json and a main.js); switch each on here.</p>}
    {state?.addons.map(addon => <div key={addon.manifest.id}>
      <label className="chrome-setting">
        <span className="theme-row-text"><strong>{addon.manifest.name}</strong>
          <small>{[addon.manifest.version && `Version ${addon.manifest.version}`, addon.manifest.author && `by ${addon.manifest.author}`].filter(Boolean).join(' ')}{addon.manifest.description ? ` — ${addon.manifest.description}` : ''}</small>
          <AddonPermissions manifest={addon.manifest} />
          {addon.problem && <small className="addon-problem">{addon.problem}</small>}</span>
        <input type="checkbox" role="switch" aria-label={`Use ${addon.manifest.name}`} checked={addon.enabled}
          disabled={!state.allowed || (Boolean(addon.problem) && !addon.enabled)}
          onChange={event => act('addon_enable', { id: addon.manifest.id, on: event.target.checked })} />
      </label>
      {addon.manifest.permissions?.credential && <form className="chrome-setting-note" onSubmit={event => {
        event.preventDefault();
        const input = event.currentTarget.elements.namedItem(addon.manifest.id);
        const value = input.value.trim();
        input.value = '';
        void act('addon_token', { id: addon.manifest.id, value }, `Saved the ${addon.manifest.name} token for this vault on this device.`);
      }}>
        <label>{{ readwise: 'Readwise', instapaper: 'Instapaper', notion: 'Notion' }[addon.manifest.permissions.credential]} access token <input name={addon.manifest.id} type="password" autoComplete="off" required maxLength={512} /></label>
        <button type="submit">Save token</button>
        <button type="button" onClick={() => act('addon_token', { id: addon.manifest.id, value: null }, `Removed the ${addon.manifest.name} token.`)}>Forget token</button>
      </form>}
      <p className="chrome-setting-note addon-remove">{removing === addon.manifest.id ? <>
        <span>Move {addon.manifest.name} to the Trash?</span>
        <button type="button" className="destructive" onClick={() => { setRemoving(null); void act('addon_remove', { id: addon.manifest.id }, `Moved ${addon.manifest.name} to the Trash.`); }}>Move to Trash</button>
        <button type="button" onClick={() => setRemoving(null)}>Cancel</button>
      </> : <button type="button" aria-label={`Remove ${addon.manifest.name}`} onClick={() => setRemoving(addon.manifest.id)}>Remove…</button>}</p>
      {addon.commands.length > 0 && <p className="chrome-setting-note">{addon.commands.map(command =>
        <button key={command.id} type="button" className="link-button" onClick={() => act('addon_run', { id: command.id })}>{command.name}</button>)}</p>}
    </div>)}
    {message && <p className="chrome-setting-note" role="status">{message}</p>}
  </section>;
}
