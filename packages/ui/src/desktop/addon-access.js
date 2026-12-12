export function addonCapabilities(host) {
  return {
    network: host.addonSearchHosts ?? (typeof host.addonNetworkGet === 'function'),
    files: typeof host.addonFile === 'function' || (host.addonTableFile ? ['openCsv', 'saveCsv', 'openXlsx', 'saveXlsx'] : false),
    credential: typeof host.addonToken === 'function',
  };
}

export async function removeAddon(addons, host, token, id) {
  await addons.remove(id);
  if (['readwise', 'instapaper', 'notion-excel'].includes(id)) await host.addonToken?.(token, id, null);
}
