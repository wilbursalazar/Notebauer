// Settings ▸ Get Add-ons… and Get Themes…: the notebauer Library on iPhone and iPad (the Mac's Settings ▸ Add-ons and Themes).
import React, { useEffect, useState } from 'react';
import { invoke } from '../desktop/backend.js';
import { readInstalledThemes } from '../desktop/theme-store.js';
import { addonAccessText } from './mobile-model.js';
import { sortReleases } from './library-files.js';
import { Sheet } from './parts.jsx';

const said = error => String(error?.message ?? error).replace(/^Error: /, '');

/** `changed()` runs after an install, so the settings beneath show it. */
export function AddonLibrary({ changed, close }) {
  const [state, setState] = useState(null);
  const [releases, setReleases] = useState(null);
  const [busy, setBusy] = useState(null);
  const [message, setMessage] = useState('');
  const load = async () => {
    setMessage('');
    try { setState(await invoke('addons_state')); setReleases(await invoke('addon_catalog')); }
    catch (error) { setReleases(current => current ?? []); setMessage(`The Library couldn't be opened. ${said(error)}`); }
  };
  useEffect(() => { void load(); }, []);
  // As on the Mac: installing switches it on; one that is on is switched off for its update, and back on after.
  async function install(release, local) {
    const { id, name, version } = release.manifest;
    setBusy(id); setMessage('');
    try {
      if (local?.enabled) await invoke('addon_enable', { id, on: false });
      try { await invoke('addon_install', { release, previous: local?.manifest.version ?? null, vaultKey: state.vaultKey }); }
      catch (error) { if (local?.enabled) await invoke('addon_enable', { id, on: true }).catch(() => {}); throw error; }
      if (!local) {
        if (!state.allowed) await invoke('addons_allow', { on: true });
        await invoke('addon_enable', { id, on: true });
      } else if (local.enabled) await invoke('addon_enable', { id, on: true });
      setMessage(local ? `Updated ${name} to ${version}.` : `Installed ${name}. It's on.`);
    } catch (error) { setMessage(said(error)); }
    setState(await invoke('addons_state').catch(() => state));
    setBusy(null);
    changed();
  }
  const { updates, available, mac } = state && releases ? sortReleases(releases, state.addons, state.capabilities) : { updates: [], available: [], mac: [] };
  const row = (release, local) => {
    const { id, name, version, description, permissions } = release.manifest;
    const access = addonAccessText(permissions, state.capabilities, id);
    return <li key={id} className="m-row-static m-library-row"><span><span>{name}</span><small>{local ? `Version ${version}. ` : ''}{description}</small>
      {access && <small>Access: {access}</small>}</span>
      <button aria-label={`${local ? 'Update' : 'Install'} ${name}`} disabled={Boolean(busy)} onClick={() => void install(release, local)}>{busy === id ? '…' : local ? 'Update' : 'Get'}</button></li>;
  };
  return <Sheet title="Get Add-ons" close={close}>
    {message && <p className="m-footnote" role="status">{message}</p>}
    {!releases && !message && <p className="m-empty">Loading the Library…</p>}
    {updates.length > 0 && <><h2 className="m-section">Updates</h2><ul className="m-list m-inset">{updates.map(({ release, local }) => row(release, local))}</ul></>}
    {available.length > 0 && <><h2 className="m-section">In the Library</h2><ul className="m-list m-inset">{available.map(release => row(release, null))}</ul></>}
    {releases?.length > 0 && !available.length && !updates.length && <p className="m-empty">You have every add-on that works here.</p>}
    {releases && !releases.length && <button className="m-prominent m-desk-insert" onClick={() => { setReleases(null); void load(); }}>Try Again</button>}
    {releases?.length > 0 && <p className="m-footnote">Add-ons are written by others and can read and change your cards. They are kept in your notes folder, so your other devices get them too.
      {mac.length > 0 && ` Only on the Mac: ${mac.join(', ')}.`}</p>}
  </Sheet>;
}

/** `use(id)` puts a theme on; `current` is the one in use. */
export function ThemeLibrary({ current, use, close }) {
  const [entries, setEntries] = useState(null);
  const [installed, setInstalled] = useState(() => readInstalledThemes(localStorage));
  const [busy, setBusy] = useState(null);
  const [message, setMessage] = useState('');
  const load = () => invoke('library_catalog').then(catalog => { setMessage(''); setEntries(catalog.themes.filter(entry => !entry.builtIn)); },
    error => { setEntries([]); setMessage(`The Library couldn't be opened. ${said(error)}`); });
  useEffect(() => { void load(); }, []);
  const attempt = async (id, action, done) => {
    setBusy(id); setMessage('');
    try { await action(); setInstalled(readInstalledThemes(localStorage)); done?.(); } catch (error) { setMessage(said(error)); }
    setBusy(null);
  };
  const themes = [...installed, ...(entries ?? []).map(entry => entry.theme).filter(theme => !installed.some(own => own.id === theme.id))];
  return <Sheet title="Get Themes" close={close}>
    {message && <p className="m-footnote" role="status">{message}</p>}
    {!entries && <p className="m-empty">Loading the Library…</p>}
    {themes.length > 0 && <ul className="m-list m-inset">{themes.map(theme => {
      const own = installed.find(item => item.id === theme.id);
      const entry = entries?.find(item => item.theme.id === theme.id);
      const newer = own && entry && entry.theme.version !== own.version;
      const get = () => attempt(theme.id, () => invoke('library_install_theme', { entry }), () => use(theme.id));
      return <li key={theme.id} className="m-row-static m-library-row">
        <i className="m-theme-swatch" aria-hidden="true" style={{ background: `linear-gradient(135deg, ${theme.colors.background}, ${theme.colors.gradientEnd})`, color: theme.colors.text }}>Aa</i>
        <span><span>{theme.name}</span><small>{theme.appearance === 'dark' ? 'Dark' : 'Light'} · by {theme.author}</small></span>
        {own && <button className="m-destructive" aria-label={`Remove ${theme.name}`} disabled={Boolean(busy)}
          onClick={() => void attempt(theme.id, () => invoke('remove_theme', { id: theme.id }), () => { if (current === theme.id) use('system'); })}>Remove</button>}
        {!own || newer ? <button aria-label={`${own ? 'Update' : 'Get'} ${theme.name}`} disabled={Boolean(busy)} onClick={() => void get()}>{busy === theme.id ? '…' : own ? 'Update' : 'Get'}</button>
          : current === theme.id ? <span className="m-secondary">In use</span> : <button aria-label={`Use ${theme.name}`} disabled={Boolean(busy)} onClick={() => use(theme.id)}>Use</button>}
      </li>;
    })}</ul>}
    {entries && !themes.length && !message && <p className="m-empty">There are no themes in the Library yet.</p>}
    {message && !entries?.length && <button className="m-prominent m-desk-insert" onClick={() => { setEntries(null); void load(); }}>Try Again</button>}
  </Sheet>;
}
