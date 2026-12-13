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
  const exportTheme = () => attempt(() => invoke('export_theme', { appearance }), saved => (saved ? 'Exported the theme.' : ''));
  return <><section>
    <h3 className="theme-library-heading">Your themes
      <span className="section-links">
        <button type="button" className="link-button" onClick={() => picker.current.click()}>Install from File…</button>
        <button type="button" className="link-button" title="Save the theme you're using as a file you can edit and share"
          onClick={exportTheme} disabled={current === 'system'}>Export Current…</button>
        <button type="button" className="link-button" title="Themes are .notebauer-theme files in your vault's Notebauer ▸ Themes folder"
          onClick={() => attempt(() => invoke('themes_open_folder'))}>Open Folder</button>
      </span></h3>
    <input hidden ref={picker} type="file" accept=".notebauer-theme,.json,application/json" onChange={async event => {
      const file = event.currentTarget.files[0];
      event.currentTarget.value = '';
      if (file) await attempt(async () => invoke('install_theme_file', { text: await file.text() }), theme => `Installed ${theme.name}.`);
    }} />
    {!installed.length && <p className="chrome-setting-note">The built-in themes are in General ▸ Appearance. Themes you add from the Library or a file appear here.</p>}
    {installed.map(theme => <ThemeRow key={theme.id} theme={theme}>
      {current === theme.id ? <span className="chrome-setting-note">In use</span> : <button type="button" onClick={() => use(theme.id)}>Use</button>}
      <button type="button" className="link-button" onClick={() => attempt(() => invoke('remove_theme', { id: theme.id }), () => `Removed ${theme.name}.`)}>Remove</button>
    </ThemeRow>)}
  </section>
  <section>
    <h3 className="theme-library-heading">From the Library
      <span className="section-links">
        <button type="button" className="link-button" onClick={() => load(true)}>Refresh</button>
        <button type="button" className="link-button" title="Design a theme on notebauer.com with live previews, then share it in the Library"
          onClick={() => invoke('open_external_card_link', { value: 'https://notebauer.com/theme-maker.html' }).catch(() => {})}>Make a Theme</button>
        <button type="button" className="link-button" onClick={() => invoke('open_external_card_link', { value: 'https://notebauer.com/library.html' }).catch(() => {})}>Website</button>
      </span></h3>
    {library.loading && <p className="chrome-setting-note">Loading the Library…</p>}
    {library.catalog?.themes.filter(entry => !entry.builtIn).map(entry => {
      const own = installed.find(theme => theme.id === entry.theme.id);
      return <ThemeRow key={entry.theme.id} theme={entry.theme}>
        {installing === entry.theme.id ? <span className="chrome-setting-note">Installing…</span>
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
  </section></>;
}

/** Built-in features that stay hidden until switched on (Swift's AddonsLibraryTab, without its placeholder rows). */
function OfficialAddonRow({ addon }) {
  const on = useAddonOn(addon.id);
  return <label className="chrome-setting theme-row">
    <span className="theme-row-text"><strong>{addon.name}</strong><small>{addon.summary}</small></span>
    <input type="checkbox" role="switch" aria-label={`Use ${addon.name}`} checked={on} onChange={event => setAddonOn(addon.id, event.target.checked)} />
  </label>;
}

export function LibraryAddons() {
  return <section>
    <h3>Built in</h3>
    <p className="chrome-setting-note">Parts of notebauer that stay out of the way until you switch them on.</p>
    {OFFICIAL_ADDONS.map(addon => <OfficialAddonRow key={addon.id} addon={addon} />)}
  </section>;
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
    <p className="chrome-setting-note">{folder ? 'Only install local code you trust.' : 'From the notebauer Library.'} Add-ons can read and edit cards when enabled.</p>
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

const errorText = error => String(error?.message ?? error).replace(/^Error: /, '');
// A folder listAddons couldn't read as an add-on at all (no manifest, wrong name, no version): Swift-era
// installers and the like. They are gathered into one notice instead of a row of red errors each.
const notAnAddon = addon => Boolean(addon.problem) && !addon.manifest.version;

/**
 * Settings ▸ Add-ons ▸ Community: add-ons live in the notebauer Library, apart from the app. Install puts one in
 * this vault's Notebauer ▸ Add-ons and switches it on; the switch, Update and Remove do the rest.
 */
export function CommunityAddons() {
  const [state, setState] = useState(null);
  const [catalog, setCatalog] = useState(null); // null: loading; []: none; or the Library's releases
  const [libraryProblem, setLibraryProblem] = useState('');
  const [busy, setBusy] = useState(null); // the id being installed/updated/removed
  const [removing, setRemoving] = useState(null);
  const [clearing, setClearing] = useState(false);
  const [reviewing, setReviewing] = useState(null);
  const [message, setMessage] = useState('');
  const picker = useRef(null);
  const load = async () => { try { setState(await invoke('addons_state')); } catch (error) { setMessage(errorText(error)); } };
  const loadLibrary = async () => {
    setLibraryProblem('');
    try { setCatalog(await invoke('addon_catalog')); }
    catch (error) { setCatalog([]); setLibraryProblem(`The Library couldn't be reached (${errorText(error)}).`); }
  };
  useEffect(() => { void load(); void loadLibrary(); }, []);
  const act = async (command, args, done) => {
    setMessage('');
    try { await invoke(command, args); await load(); if (done) setMessage(done); } catch (error) { setMessage(errorText(error)); }
  };
  // Install or update in one step: an add-on that is on is switched off for the update and back on after.
  const install = async (release, local) => {
    const { id, name } = release.manifest;
    setBusy(id); setMessage('');
    try {
      if (local?.enabled) await invoke('addon_enable', { id, on: false });
      await invoke('addon_install', { release, previous: local?.manifest.version ?? null, vaultKey: state.vaultKey });
      if (!state.allowed) await invoke('addons_allow', { on: true });
      await invoke('addon_enable', { id, on: true });
      setMessage(local ? `Updated ${name} to ${release.manifest.version}.` : `Installed ${name}. It's on.`);
    } catch (error) { setMessage(errorText(error)); }
    finally { setBusy(null); await load(); }
  };
  const addons = state?.addons ?? [];
  const usable = addons.filter(addon => !notAnAddon(addon));
  const stale = addons.filter(notAnAddon);
  const releaseOf = id => catalog?.find(release => release.manifest.id === id);
  const available = (catalog ?? []).filter(release => !addons.some(addon => addon.manifest.id === release.manifest.id));
  return <section className="addons-community">
    {reviewing && state && <AddonBrowser installed={addons} reload={load} folder={reviewing} vaultKey={state.vaultKey} close={() => setReviewing(null)} />}
    <h3 className="theme-library-heading">Community add-ons</h3>
    <label className="chrome-setting">
      <span className="theme-row-text"><strong>Run community add-ons</strong>
        <small>Add-ons are written by others and live in the notebauer Library, not in the app. They can read and write cards; network requests ask you first. Switching this off stops them all.</small></span>
      <input type="checkbox" role="switch" aria-label="Run community add-ons" checked={Boolean(state?.allowed)} disabled={!state} onChange={event => act('addons_allow', { on: event.target.checked })} />
    </label>

    {usable.length > 0 && <h4 className="addons-subhead">In this vault</h4>}
    {usable.map(addon => {
      const { id, name, version, description } = addon.manifest;
      const release = releaseOf(id);
      const update = release && newerAddon(release.manifest.version, version) ? release : null;
      return <div key={id} className="addon-entry">
        <label className="chrome-setting">
          <span className="theme-row-text"><strong>{name} <span className="addon-version">{version}</span></strong>
            {description && <small>{description}</small>}
            <AddonPermissions manifest={addon.manifest} />
            {addon.problem && <small className="addon-problem">{addon.problem}</small>}</span>
          <input type="checkbox" role="switch" aria-label={`Use ${name}`} checked={addon.enabled && Boolean(state.allowed)}
            disabled={!state.allowed || busy === id || (Boolean(addon.problem) && !addon.enabled)}
            onChange={event => act('addon_enable', { id, on: event.target.checked })} />
        </label>
        <p className="addon-actions">
          {update && <button type="button" disabled={Boolean(busy)} onClick={() => install(update, addon)}>{busy === id ? 'Updating…' : `Update to ${update.manifest.version}`}</button>}
          {removing === id ? <>
            <span>Move {name} to the Trash?</span>
            <button type="button" className="destructive" onClick={() => { setRemoving(null); void act('addon_remove', { id }, `Moved ${name} to the Trash.`); }}>Move to Trash</button>
            <button type="button" onClick={() => setRemoving(null)}>Cancel</button>
          </> : <button type="button" className="link-button" aria-label={`Remove ${name}`} disabled={Boolean(busy)} onClick={() => setRemoving(id)}>Remove…</button>}
        </p>
        {addon.manifest.permissions?.credential && <form className="addon-actions" onSubmit={event => {
          event.preventDefault();
          const input = event.currentTarget.elements.namedItem(id);
          const value = input.value.trim();
          input.value = '';
          void act('addon_token', { id, value }, `Saved the ${name} token for this vault on this device.`);
        }}>
          <label>{{ readwise: 'Readwise', instapaper: 'Instapaper', notion: 'Notion' }[addon.manifest.permissions.credential]} access token <input name={id} type="password" autoComplete="off" required maxLength={512} /></label>
          <button type="submit">Save</button>
          <button type="button" className="link-button" onClick={() => act('addon_token', { id, value: null }, `Removed the ${name} token.`)}>Forget</button>
        </form>}
      </div>;
    })}

    {stale.length > 0 && <div className="addon-stale" role="note">
      <p><strong>{stale.length === 1 ? 'One folder' : `${stale.length} folders`} in Notebauer ▸ Add-ons {stale.length === 1 ? "isn't an add-on" : "aren't add-ons"} this app can run</strong> ({stale.map(addon => addon.manifest.id).join(', ')}). They may be left from an older version of notebauer.</p>
      <p className="addon-actions">{clearing ? <>
        <span>Move {stale.length === 1 ? 'it' : 'them'} to the Trash? You can put {stale.length === 1 ? 'it' : 'them'} back from there.</span>
        <button type="button" className="destructive" onClick={async () => {
          setClearing(false); setMessage('');
          try { for (const addon of stale) await invoke('addon_remove', { id: addon.manifest.id }); setMessage(`Moved ${stale.length === 1 ? 'the folder' : `${stale.length} folders`} to the Trash.`); }
          catch (error) { setMessage(errorText(error)); }
          await load();
        }}>Move to Trash</button>
        <button type="button" onClick={() => setClearing(false)}>Cancel</button>
      </> : <>
        <button type="button" onClick={() => setClearing(true)}>Move to Trash…</button>
        <button type="button" className="link-button" onClick={() => act('addons_open_folder', {})}>Show in Finder</button>
      </>}</p>
    </div>}

    <h4 className="addons-subhead">From the Library
      <button type="button" className="link-button" disabled={catalog === null} onClick={() => { setCatalog(null); void loadLibrary(); }}>Check again</button></h4>
    {catalog === null && <p className="chrome-setting-note">Loading the Library…</p>}
    {libraryProblem && <p className="chrome-setting-note" role="status">⚠︎ {libraryProblem}</p>}
    {catalog && !libraryProblem && !available.length && <p className="chrome-setting-note">You have every add-on in the Library.</p>}
    {available.map(release => {
      const { id, name, version, description } = release.manifest;
      return <div key={id} className="chrome-setting">
        <span className="theme-row-text"><strong>{name} <span className="addon-version">{version}</span></strong>
          <small>{description}</small>
          <AddonPermissions manifest={release.manifest} /></span>
        <button type="button" disabled={!state || Boolean(busy)} onClick={() => install(release, null)}>{busy === id ? 'Installing…' : 'Install'}</button>
      </div>;
    })}

    {message && <p className="chrome-setting-note" role="status">{message}</p>}
    <p className="chrome-setting-note addon-developer">Making one?{' '}
      <button type="button" className="link-button" disabled={!state} onClick={() => picker.current.click()}>Install from folder…</button>
      <input hidden type="file" webkitdirectory="" ref={picker} onChange={async event => {
        const files = Array.from(event.currentTarget.files);
        event.currentTarget.value = '';
        if (!files.length) return;
        setMessage('');
        try { setReviewing(await readAddonFolder(files)); } catch (error) { setMessage(errorText(error)); }
      }} />
      <button type="button" className="link-button" onClick={() => act('addons_reload', {}, 'Reloaded the add-ons.')}>Reload</button>
      <button type="button" className="link-button" onClick={() => act('addons_open_folder', {})}>Open Add-ons Folder</button>
      {' '}Commands appear in the command palette (⇧⌘P).</p>
  </section>;
}
