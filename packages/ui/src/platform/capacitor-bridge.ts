// The vault bridge on iPhone, iPad and Android: the same shape as Electron's, backed by the
// NotebauerVault plugin (apps/mobile/ios/App/App/VaultPlugin.swift), so the interface and core
// run unchanged. Outside edits (iCloud, the Mac) are picked up when the app comes back to the front.
import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { accountHosts, requestAccount } from '../mobile/addon-account.js';
import { addonPrompt } from '../desktop/addon-prompt.js';
import sourceLookup from '../../../../apps/desktop/source-lookup.cjs';
import { searchHosts, searchRequest } from '../mobile/addon-search.js';
import { libraryFiles } from '../mobile/library-files.js';
import { exchangeTable } from '../mobile/addon-tables.js';
import type { OpenedVault, UniversalBridge } from './electron-fs.ts';

interface SearchResult { status: number; contentType: string; text: string }

interface VaultPlugin {
  addonToken(request: { token: number; id: string; value: string | null }): Promise<void>;
  addonSearch(request: { token: number; id: string; query: string }): Promise<SearchResult>;
  choose(): Promise<{ vault: OpenedVault | null }>;
  restore(): Promise<{ vault: OpenedVault | null }>;
  fs(request: { token: number; op: string; args: unknown[] }): Promise<{ value: unknown }>;
  openBook(request: { token: number; id: string; script: string }): Promise<{ base: string }>;
  readRecovery(request: { key: string }): Promise<{ text: string | null }>;
  writeRecovery(request: { key: string; text: string | null }): Promise<void>;
}

const Vault = registerPlugin<VaultPlugin>('NotebauerVault');
// Card deep links (notebauer://card/…): iOS hands them to App.swift, which queues them in the links
// plugin (CapacitorView.swift); "link" says one arrived while the app was running.
const Links = registerPlugin<{
  take(): Promise<{ links: string[] }>;
  addListener(event: 'link', listener: () => void): Promise<{ remove(): Promise<void> }>;
}>('NotebauerLinks');
const Shared = registerPlugin<{
  waiting(): Promise<{ clips: { id: string; clip: string }[] }>;
  remove(request: { id: string }): Promise<void>;
}>('NotebauerShared');
const localLinks: string[] = [];
const announceLink = () => window.dispatchEvent(new CustomEvent('notebauer-card-link'));
if (Capacitor.isNativePlatform()) void Links.addListener('link', announceLink).catch(() => {});
const Native = registerPlugin<{
  openExternal(request: { url: string }): Promise<void>;
  print(request: { uri: string; title: string; width: number; height: number }): Promise<{ printed: boolean }>;
}>('NotebauerPrint');

/** A PDF written to Caches/NotebauerPrint/<uuid>/<name>.pdf, where the print plugin accepts it. */
async function cachedPdf(pdf: Uint8Array, name: string) {
  const folder = `NotebauerPrint/${crypto.randomUUID()}`;
  const clean = name.replace(/[\\/:\u0000-\u001f]/g, '_').trim() || 'Notebauer';
  const { uri } = await Filesystem.writeFile({ path: `${folder}/${clean}.pdf`, directory: Directory.Cache, data: toBase64(pdf), recursive: true });
  return { folder, uri, clean };
}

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

// The Library, fetched natively and never from a cache, so a new release is seen at once.
const library = libraryFiles(async (url: string) => {
  const answer = await CapacitorHttp.get({ url, headers: { 'User-Agent': 'notebauer', 'Cache-Control': 'no-cache' }, responseType: 'text', connectTimeout: 15000, readTimeout: 20000 });
  return { status: answer.status, text: typeof answer.data === 'string' ? answer.data : JSON.stringify(answer.data) };
});

export const capacitorBridge: UniversalBridge = {
  ...library,
  bulk: Capacitor.getPlatform() === 'ios',
  choose: async () => opened((await Vault.choose()).vault),
  restore: async () => opened((await Vault.restore()).vault),
  async fs(token, op, ...args) {
    if (op === 'writeBytes') args = [args[0], toBase64(args[1] as Uint8Array), args[2] ?? {}];
    if (op === 'writeText') args = [args[0], args[1], args[2] ?? {}];
    const { value } = await Vault.fs({ token, op, args });
    return op === 'readBytes' ? fromBase64(value as string) : value;
  },
  ...(Capacitor.getPlatform() === 'ios' && {
    openBook: async (token: number, id: string, script: string) => (await Vault.openBook({ token, id, script })).base,
    addonSearchHosts: { ...searchHosts, ...accountHosts },
    async addonToken(token: number, id: string, value: string | null) {
      if (token !== current) throw new Error('The vault is no longer open.');
      await Vault.addonToken({ token, id, value });
    },
    async addonAccountGet(token: number, addon: { id: string }, url: string, signal: AbortSignal) {
      return requestAccount(addon, url, signal, async (detail: string) =>
        await addonPrompt({ name: addon.id }, detail, ['Decline', 'Allow once'], signal) === 1,
      async (id: string, query: string) => {
        if (token !== current) throw new Error('The vault is no longer open.');
        return Vault.addonSearch({ token, id, query });
      });
    },
    async addonNetworkGet(token: number, id: string, url: string) {
      if (token !== current) throw new Error('The vault is no longer open.');
      const request = searchRequest(id, url);
      const result = await Vault.addonSearch({ token, ...request });
      if (token !== current) throw new Error('The vault is no longer open.');
      return result;
    },
  }),
  async addonTableFile(token, id, action, payload, signal) {
    const check = () => {
      if (signal.aborted || current !== token) throw new Error('The add-on command has ended.');
    };
    return exchangeTable(id, action, payload, signal, check, async (bytes: Uint8Array, name: string) => {
      const folder = `NotebauerTables/${crypto.randomUUID()}`;
      const { uri } = await Filesystem.writeFile({ path: `${folder}/${name}`, directory: Directory.Cache, data: toBase64(bytes), recursive: true });
      try {
        check();
        await Share.share({ files: [uri], title: name });
        return true;
      } catch (error) {
        await Filesystem.rmdir({ path: folder, directory: Directory.Cache, recursive: true }).catch(() => {});
        if (error instanceof Error && /cancel/i.test(error.message)) return null;
        throw error;
      }
    });
  },
  zoom: async () => {},
  quit: async () => {},
  fullscreen: async () => false,
  // A notebauer://card link inside a card opens that card here rather than going round through iOS.
  openExternal: async url => {
    if (/^notebauer:\/\/card(?:[/?]|$)/i.test(String(url).trim())) { localLinks.push(String(url).trim()); announceLink(); return; }
    await Native.openExternal({ url });
  },
  sharedClips: async () => (Capacitor.isNativePlatform() ? (await Shared.waiting()).clips : []),
  removeShared: id => Shared.remove({ id }),
  takeLinks: async () => {
    const native = Capacitor.isNativePlatform() ? (await Links.take().catch(() => ({ links: [] }))).links : [];
    return [...native, ...localLinks.splice(0)];
  },
  // AirPrint, on the card's own paper size (the plugin picks the closest paper, as Swift's CardPrinter).
  async print({ pdf, width, height }) {
    const { folder, uri } = await cachedPdf(pdf, 'Notebauer');
    try { return (await Native.print({ uri, title: 'Notebauer', width, height })).printed; }
    finally { await Filesystem.rmdir({ path: folder, directory: Directory.Cache, recursive: true }).catch(() => {}); }
  },
  // Save PDF: the share sheet (Save to Files, AirDrop, Mail), as Swift's ShareSheet.
  async exportPdf(pdf, name) {
    const { uri, clean } = await cachedPdf(pdf, name);
    try { await Share.share({ files: [uri], title: clean }); }
    catch (error) {
      if (error instanceof Error && /cancel/i.test(error.message)) return null;
      throw error;
    }
    return `${clean}.pdf`;
  },
  // New Source… lookup (ISBN, DOI, arXiv ID, web address), fetched natively: a web view may not read other sites' answers.
  lookupSource: (value: string) => sourceLookup.lookupSource(value, async (url: string, accept: string) => {
    const answer = await CapacitorHttp.get({ url, headers: { 'User-Agent': 'notebauer (source lookup)', Accept: accept }, responseType: 'text', connectTimeout: 15000, readTimeout: 15000 });
    return { status: answer.status, text: typeof answer.data === 'string' ? answer.data : JSON.stringify(answer.data) };
  }),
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
