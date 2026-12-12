import React, { useState } from 'react';
import { newerAddon } from '@notebauer/core/addon-catalog.ts';
import { invoke } from '../desktop/backend.js';
import { addonAccessText } from './mobile-model.js';

export function AddonBrowser({ state, reload }) {
  const [packages, setPackages] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function browse() {
    setMessage('');
    if (packages) { setPackages(null); return; }
    setBusy(true);
    try {
      const { bundledAddons } = await import('./bundled-addons.js');
      setPackages(await bundledAddons());
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  async function install(item, previous) {
    setBusy(true);
    setMessage('');
    try {
      await invoke('addon_install', { ...item, previous, vaultKey: state.vaultKey });
      await reload();
      setMessage(item.release.manifest.name + ' installed. Turn it on below when ready.');
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  return <>
    <li><button disabled={busy} aria-expanded={Boolean(packages)} onClick={browse}>
      {packages ? 'Hide bundled add-ons' : 'Browse bundled add-ons'}
    </button></li>
    {message && <li role="status" className="m-row-static">{message}</li>}
    {packages && <li className="m-row-static m-addon-info">These add-ons come with the app. When enabled, they can read and change cards. Switch an add-on off before updating it.</li>}
    {packages?.map(item => {
      const { manifest } = item.release;
      const local = state.addons.find(addon => addon.manifest.id === manifest.id);
      const update = local && newerAddon(manifest.version, local.manifest.version);
      return <li key={manifest.id} className="m-row-static m-addon-package">
        <span><strong>{manifest.name} · {manifest.version}</strong>
          <span className="m-addon-info">{manifest.description}</span>
          <span className="m-addon-info">{addonAccessText(manifest.permissions, state.capabilities, manifest.id)}</span>
        </span>
        {local && !update ? <small>{local.problem ? 'Check installation' : 'Installed'}</small> :
          <button disabled={busy || local?.enabled} onClick={() => install(item, local?.manifest.version ?? null)}>
            {update ? 'Update' : 'Install'} {manifest.name}
          </button>}
      </li>;
    })}
  </>;
}
