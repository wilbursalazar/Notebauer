// The vault bridge on iPhone, iPad and Android: the same shape as Electron's, backed by the
// NotebauerVault plugin (apps/mobile/ios/App/App/VaultPlugin.swift), so the interface and core
// run unchanged. Outside edits (iCloud, the Mac) are picked up when the app comes back to the front.
import { registerPlugin } from '@capacitor/core';
import type { OpenedVault, UniversalBridge } from './electron-fs.ts';

interface VaultPlugin {
  choose(): Promise<{ vault: OpenedVault | null }>;
  restore(): Promise<{ vault: OpenedVault | null }>;
  fs(request: { token: number; op: string; args: unknown[] }): Promise<{ value: unknown }>;
  readRecovery(request: { key: string }): Promise<{ text: string | null }>;
  writeRecovery(request: { key: string; text: string | null }): Promise<void>;
}

const Vault = registerPlugin<VaultPlugin>('NotebauerVault');
const Native = registerPlugin<{ openExternal(request: { url: string }): Promise<void> }>('NotebauerPrint');

function toBase64(data: Uint8Array) {
  let binary = '';
  for (let index = 0; index < data.length; index += 0x8000) binary += String.fromCharCode(...data.subarray(index, index + 0x8000));
  return btoa(binary);
}

function fromBase64(text: string) {
  const binary = atob(text);
  const data = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) data[index] = binary.charCodeAt(index);
  return data;
}

let current: number | null = null;
const opened = (vault: OpenedVault | null) => {
  if (vault) current = vault.token;
  return vault;
};

export const capacitorBridge: UniversalBridge = {
  choose: async () => opened((await Vault.choose()).vault),
  restore: async () => opened((await Vault.restore()).vault),
  async fs(token, op, ...args) {
    if (op === 'writeBytes') args = [args[0], toBase64(args[1] as Uint8Array), args[2] ?? {}];
    if (op === 'writeText') args = [args[0], args[1], args[2] ?? {}];
    const { value } = await Vault.fs({ token, op, args });
    return op === 'readBytes' ? fromBase64(value as string) : value;
  },
  zoom: async () => {},
  quit: async () => {},
  fullscreen: async () => false,
  openExternal: async url => { await Native.openExternal({ url }); },
  reveal: async () => { throw new Error('Open the Files app to find this card.'); },
  saveAs: async () => { throw new Error('Save As is not available on iPhone and iPad yet.'); },
  readRecovery: async key => (await Vault.readRecovery({ key })).text,
  writeRecovery: async (key, text) => { await Vault.writeRecovery({ key, text }); },
  onClose: async () => {},
  closeConfirmed: async () => {},
  onChanged(handler) {
    const refresh = () => {
      if (document.visibilityState === 'visible' && current !== null) handler({ token: current, paths: [], full: true });
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  },
};
