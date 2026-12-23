// Community add-ons in the Obsidian manner: each lives in `<vault>/Notebauer/Add-ons/<id>/` with a
// `manifest.json` and a `main.js`, and is switched on in Settings ▸ Add-ons; which are on is kept in
// `.notebauer/community-addons.json` (Obsidian's community-plugins.json). Unlike Obsidian, an add-on
// never runs inside the app's window: its code runs in a worker with no window, no Node, no Electron
// and no direct network (the window's security policy covers its workers), and reaches the app only through
// the calls AddonHost answers. API version 1 is stable: calls are only ever added to it.
import type { SearchIndex } from './search.ts';
import { parseBlocks, parseTable } from './blocks.ts';
import { addonNetworkHosts, addonNetworkURL, type AddonNetworkResponse } from './addon-network.ts';
import { CONFIG_FOLDER, NOTEBAUER_FOLDER, type FileSystem } from './fs.ts';

export const ADDONS_FOLDER = `${NOTEBAUER_FOLDER}/Add-ons`;
/** Where add-ons were kept before 1.0.4 (hidden in Finder); moved to ADDONS_FOLDER when the vault opens. */
export const LEGACY_ADDONS_FOLDER = `${CONFIG_FOLDER}/addons`;
export const ENABLED_ADDONS_FILE = `${CONFIG_FOLDER}/community-addons.json`;
export const ADDON_API_VERSION = 2;
export const MAX_ADDON_CODE = 2 * 1024 * 1024;
export const MAX_ADDON_DATA = 1024 * 1024;
/** The events an add-on can listen for (notebauer.events.on). Version 1 may add names, never remove them. */
export const ADDON_EVENTS = ['card-saved', 'card-created', 'card-moved', 'card-deleted'] as const;
export type AddonEvent = typeof ADDON_EVENTS[number];

export interface AddonManifest {
  id: string;
  name: string;
  version: string;
  apiVersion: number;
  description: string;
  author: string;
  permissions?: { network?: string[]; credential?: 'readwise' | 'instapaper' | 'notion'; files?: ('openCsv' | 'saveCsv' | 'openXlsx' | 'saveXlsx' | 'openDocument' | 'saveDocument')[] };
}

export interface InstalledAddon { manifest: AddonManifest; enabled: boolean; problem?: string }

export class AddonError extends Error {}

const ADDON_ID = /^[a-z][a-z0-9-]{0,47}$/;
const text = (value: unknown, limit: number) => typeof value === 'string' ? value.trim().slice(0, limit) : '';

/** Reads a manifest; the folder's name must be the add-on's ID, as in Obsidian. */
export function parseManifest(source: string, folder: string): AddonManifest {
  let value: Record<string, unknown>;
  try { value = JSON.parse(source); } catch { throw new AddonError('manifest.json is not valid JSON.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AddonError('manifest.json must be an object.');
  const id = value.id;
  if (typeof id !== 'string' || !ADDON_ID.test(id)) throw new AddonError('The ID must be lower-case letters, digits and hyphens.');
  if (id !== folder) throw new AddonError(`The folder must be named “${id}”, the add-on's ID.`);
  const name = text(value.name, 80);
  if (!name) throw new AddonError('The add-on needs a name.');
  const version = text(value.version, 32);
  if (!/^\d+(\.\d+){0,3}([-+][0-9A-Za-z.-]+)?$/.test(version)) throw new AddonError('The version must look like 1.0.0.');
  const apiVersion = value.apiVersion ?? 1;
  if (apiVersion !== 1 && apiVersion !== ADDON_API_VERSION) throw new AddonError(`This add-on needs add-on API ${String(apiVersion)}; this app has ${ADDON_API_VERSION}.`);
  const identity = { id, name, version, apiVersion, description: text(value.description, 400), author: text(value.author, 80) };
  if (apiVersion !== 2 || value.permissions === undefined) return identity;
  const permissions = value.permissions as Record<string, unknown>;
  if (!permissions || typeof permissions !== 'object' || Array.isArray(permissions)) throw new AddonError('Permissions must be an object.');
  const files = permissions.files;
  if (files !== undefined && (!Array.isArray(files) || !files.length || files.length > 6 ||
      files.some(action => !['openCsv', 'saveCsv', 'openXlsx', 'saveXlsx', 'openDocument', 'saveDocument'].includes(action)))) throw new AddonError('Invalid file permissions.');
  const access = files ? { files } : {};
  if (permissions.credential !== undefined) {
    if (permissions.credential === 'notion') {
      if (id !== 'notion-excel' || !Array.isArray(permissions.network) || permissions.network.length !== 1 ||
          permissions.network[0] !== 'api.notion.com') throw new AddonError('Notion requires the notion-excel ID and only api.notion.com.');
      return { ...identity, permissions: { ...access, network: ['api.notion.com'], credential: 'notion' } };
    }
    if (permissions.credential === 'instapaper') {
      if (id !== 'instapaper' || !Array.isArray(permissions.network) || permissions.network.length !== 1 ||
          permissions.network[0] !== 'www.instapaper.com') throw new AddonError('Instapaper requires its own ID and only www.instapaper.com.');
      return { ...identity, permissions: { ...access, network: ['www.instapaper.com'], credential: 'instapaper' } };
    }
    if (permissions.credential !== 'readwise' || id !== 'readwise' || !Array.isArray(permissions.network) ||
        permissions.network.length !== 1 || permissions.network[0] !== 'readwise.io') {
      throw new AddonError('Readwise credentials require the readwise add-on and only readwise.io.');
    }
    return { ...identity, permissions: { ...access, network: ['readwise.io'], credential: 'readwise' } };
  }
  if (permissions.network === undefined) return files ? { ...identity, permissions: access } : identity;
  try { return { ...identity, permissions: { ...access, network: addonNetworkHosts(permissions.network) } }; }
  catch (error) { throw new AddonError((error as Error).message); }
}

async function enabledIds(fs: FileSystem): Promise<string[]> {
  if (!(await fs.stat(ENABLED_ADDONS_FILE))) return [];
  try {
    const value = JSON.parse(await fs.readText(ENABLED_ADDONS_FILE));
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  } catch { return []; }
}

/** The add-ons in the folder, by name, with whether each is on and why one can't run. */
export async function listAddons(fs: FileSystem): Promise<InstalledAddon[]> {
  const info = await fs.stat(ADDONS_FOLDER);
  if (info?.kind !== 'directory') return [];
  const enabled = new Set(await enabledIds(fs));
  const addons: InstalledAddon[] = [];
  for (const entry of await fs.list(ADDONS_FOLDER)) {
    if (entry.kind !== 'directory' || entry.name.startsWith('.')) continue;
    const folder = `${ADDONS_FOLDER}/${entry.name}`;
    const fallback: AddonManifest = { id: entry.name, name: entry.name, version: '', apiVersion: ADDON_API_VERSION, description: '', author: '' };
    try {
      if (!(await fs.stat(`${folder}/manifest.json`))) throw new AddonError('There is no manifest.json.');
      const manifest = parseManifest(await fs.readText(`${folder}/manifest.json`), entry.name);
      const code = await fs.stat(`${folder}/main.js`);
      if (!code) throw new AddonError('There is no main.js.');
      addons.push({ manifest, enabled: enabled.has(manifest.id) });
    } catch (error) {
      if (!(error instanceof AddonError)) throw error;
      addons.push({ manifest: fallback, enabled: false, problem: error.message });
    }
  }
  return addons.sort((a, b) => a.manifest.name.localeCompare(b.manifest.name, undefined, { sensitivity: 'base' }));
}

/** Switches an add-on off and moves its folder to the Trash (it can be put back from there). */
export async function removeAddon(fs: FileSystem, id: string): Promise<void> {
  if (typeof id !== 'string' || !id || id.includes('/') || id.startsWith('.')) throw new AddonError('Choose an add-on to remove.');
  const folder = `${ADDONS_FOLDER}/${id}`;
  if ((await fs.stat(folder))?.kind !== 'directory') throw new AddonError('That add-on is no longer in the vault.');
  // The folder first: where there is no Trash this fails, and the add-on stays as it was.
  await fs.trash(folder);
  if ((await enabledIds(fs)).includes(id)) await setAddonEnabled(fs, id, false);
}

/** Switches one add-on on or off. */
export async function setAddonEnabled(fs: FileSystem, id: string, on: boolean): Promise<string[]> {
  if (!ADDON_ID.test(id)) throw new AddonError('That is not an add-on ID.');
  const current = await enabledIds(fs);
  const next = on ? [...new Set([...current, id])] : current.filter(item => item !== id);
  if (!(await fs.stat(CONFIG_FOLDER))) await fs.mkdir(CONFIG_FOLDER);
  await fs.writeText(ENABLED_ADDONS_FILE, JSON.stringify(next, null, 2) + '\n');
  return next;
}

/** Makes the add-ons folder if it isn't there (for "Open Add-ons Folder"). */
export async function ensureAddonsFolder(fs: FileSystem): Promise<string> {
  if (!(await fs.stat(NOTEBAUER_FOLDER))) await fs.mkdir(NOTEBAUER_FOLDER);
  if (!(await fs.stat(ADDONS_FOLDER))) await fs.mkdir(ADDONS_FOLDER);
  return ADDONS_FOLDER;
}

export async function addonDigest(code: string) {
  const bytes = new TextEncoder().encode(code);
  if (!code.trim() || bytes.length > MAX_ADDON_CODE) throw new Error('Invalid add-on code size.');
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

/** Check the exact script used by the worker against the installed package before starting. */
export async function readAddonCode(fs: FileSystem, id: string, expected?: AddonManifest): Promise<string> {
  if (!ADDON_ID.test(id)) throw new AddonError('That is not an add-on ID.');
  const bytes = await fs.readBytes(`${ADDONS_FOLDER}/${id}/main.js`);
  if (bytes.length > MAX_ADDON_CODE) throw new AddonError('main.js is larger than 2 MB.');
  const source = await fs.readText(`${ADDONS_FOLDER}/${id}/manifest.json`);
  const current = parseManifest(source, id);
  if (expected && JSON.stringify(current) !== JSON.stringify(expected)) {
    throw new AddonError('The add-on manifest changed. Reload and review its permissions.');
  }
  const code = new TextDecoder().decode(bytes);
  const checksum = JSON.parse(source).sha256;
  if (checksum !== undefined && checksum !== await addonDigest(code)) {
    throw new AddonError('The script does not match the installed checksum. Restore the matching files before enabling this add-on.');
  }
  return code;
}

/**
 * What runs in the worker before the add-on's code: the `notebauer` object the add-on calls. Every
 * call is a message to the host, answered with a promise. The add-on may set `module.exports` to an
 * object with `onload(notebauer)` and `onunload()`, or just call `notebauer` at the top level.
 */
const workerPrelude = String.raw`(apiVersion => {
  'use strict';
  const post = self.postMessage.bind(self);
  let next = 1;
  const pending = new Map();
  const commands = new Map();
  const listeners = new Map();
  const call = (method, ...args) => new Promise((resolve, reject) => {
    const id = next++;
    pending.set(id, { resolve, reject });
    post({ type: 'call', id, method, args });
  });
  const api = Object.freeze({
    apiVersion,
    ...(apiVersion === 2 ? {
      tables: Object.freeze({ parse: markdown => call('tables.parse', markdown), blocks: markdown => call('tables.blocks', markdown) }),
      files: Object.freeze({
        openCsv: () => call('files.openCsv'), saveCsv: rows => call('files.saveCsv', rows),
        openXlsx: () => call('files.openXlsx'), saveXlsx: rows => call('files.saveXlsx', rows),
        openDocument: () => call('files.openDocument'),
        saveDocument: (markdown, format) => call('files.saveDocument', { markdown, format }),
      }),
      network: Object.freeze({ get: url => call('network.get', url) }),
    } : {}),
    commands: Object.freeze({
      add(command) {
        if (!command || typeof command.callback !== 'function') throw new TypeError('A command needs a callback.');
        commands.set(String(command.id), command.callback);
        return call('commands.add', { id: String(command.id), name: String(command.name ?? command.id) });
      },
      remove(id) { commands.delete(String(id)); return call('commands.remove', String(id)); },
    }),
    templates: Object.freeze({ add: template => call('templates.add', template) }),
    vault: Object.freeze({
      ...(apiVersion === 2 ? {
        query: (filters = {}) => call('vault.query', filters),
        replace: (path, expected, text) => call('vault.replace', path, expected, text),
      } : {}),
      list: () => call('vault.list'),
      read: path => call('vault.read', path),
      create: (path, text) => call('vault.create', path, text),
      modify: (path, text) => call('vault.modify', path, text),
    }),
    data: Object.freeze({ load: () => call('data.load'), save: value => call('data.save', value) }),
    ui: Object.freeze({
      ...(apiVersion === 2 ? { prompt: (label, choices) => call('ui.prompt', label, choices) } : {}),
      notice: message => call('ui.notice', String(message)) }),
    events: Object.freeze({
      on(name, callback) {
        if (typeof callback !== 'function') throw new TypeError('A listener must be a function.');
        const set = listeners.get(name) ?? new Set();
        set.add(callback); listeners.set(name, set);
        return () => set.delete(callback);
      },
    }),
  });
  const module = { exports: {} };
  const report = error => post({ type: 'error', message: String(error && error.message || error) });
  self.onmessage = async ({ data }) => {
    try {
      if (data.type === 'result') {
        const waiting = pending.get(data.id);
        pending.delete(data.id);
        if (!waiting) return;
        if ('error' in data) waiting.reject(new Error(data.error)); else waiting.resolve(data.value);
      } else if (data.type === 'command') {
        const callback = commands.get(data.id);
        if (callback) await callback();
        post({ type: 'done', ticket: data.ticket });
      } else if (data.type === 'event') {
        for (const callback of listeners.get(data.name) ?? []) await callback(data.payload);
      } else if (data.type === 'unload') {
        if (typeof module.exports.onunload === 'function') await module.exports.onunload();
        post({ type: 'unloaded' });
      }
    } catch (error) {
      report(error);
      if (data.type === 'command') post({ type: 'done', ticket: data.ticket });
    }
  };
  self.__notebauerStart = async run => {
    try {
      run(api, module);
      if (typeof module.exports.onload === 'function') await module.exports.onload(api);
      post({ type: 'loaded' });
    } catch (error) { report(error); post({ type: 'loaded', failed: true }); }
  };
})
`;

export const ADDON_PRELUDE = workerPrelude + '(1);';

/** The worker's whole script: the prelude, then the add-on's code with only `notebauer` and `module` in scope. */
export function addonScript(code: string, version = 1): string {
  if (version !== 1 && version !== 2) throw new AddonError('Unsupported add-on API.');
  const prelude = version === 1 ? ADDON_PRELUDE : workerPrelude + '(2);';
  return `${prelude}\nself.__notebauerStart(function (notebauer, module) { const exports = module.exports;\n${code}\n});\n`;
}

/** How the host talks to the worker; the browser's Worker fits it. */
export interface AddonPort {
  postMessage(message: unknown): void;
  onmessage: ((event: { data: any }) => void) | null;
  terminate(): void;
}

/** What the platform lets add-ons do with the vault and the window. */
export interface AddonServices {
  fs: FileSystem;
  queryCards?: SearchIndex['queryCards'];
  listCards(): Promise<Array<{ path: string; title: string }>>;
  readCard(path: string): Promise<string>;
  createCard(path: string, text: string): Promise<string>;
  modifyCard(path: string, text: string, expected?: string): Promise<string>;
  notice(addon: AddonManifest, message: string): void;
  prompt?(addon: AddonManifest, label: string, choices: string[] | undefined, signal: AbortSignal): Promise<string | number | null>;
  file?(addon: AddonManifest, action: string, payload: unknown, signal: AbortSignal): Promise<string[][] | Array<{ name: string; rows: string[][] }> | string | true | null>;
  accountGet?(addon: AddonManifest, url: string, signal: AbortSignal): Promise<AddonNetworkResponse>;
  networkGet?(addon: AddonManifest, url: string): Promise<AddonNetworkResponse>;
}

export interface AddonCommand { id: string; addon: string; name: string }
export interface AddonTemplate { key: string; addon: string; name: string; kind: 'quick' | 'research' | 'zettel'; markdown: string }

const TEMPLATE_KINDS = new Set(['quick', 'research', 'zettel']);

/** A card path an add-on may write: a Markdown file in the vault, outside `.notebauer` and `Notebauer`. */
function cardPath(path: unknown): string {
  if (typeof path !== 'string' || !/\.md$/i.test(path)) throw new AddonError('Add-ons may only write Markdown cards (.md).');
  const parts = path.split('/');
  if (parts[0] === NOTEBAUER_FOLDER || parts.some(part => !part || part === '.' || part === '..' || part.startsWith('.') || /[\\:\0]/.test(part))) {
    throw new AddonError('That path is not a card in the vault.');
  }
  return path;
}

/**
 * Runs one add-on: starts its worker, answers its calls, keeps the commands and card templates it
 * adds, and stops it. A call outside the API is refused, never forwarded.
 */
export class AddonHost {
  readonly commands = new Map<string, AddonCommand>();
  readonly templates = new Map<string, AddonTemplate>();
  readonly problems: string[] = [];
  private readonly finished = new Map<number, () => void>();
  private ticket = 0;
  private loadedResolve!: (ok: boolean) => void;
  readonly loaded = new Promise<boolean>(resolve => { this.loadedResolve = resolve; });
  private stopped = false;
  private stopping = false;
  private dialog?: AbortController;
  private requesting = false;

  readonly manifest: AddonManifest;
  private readonly port: AddonPort;
  private readonly services: AddonServices;
  private readonly changed: () => void;

  constructor(manifest: AddonManifest, port: AddonPort, services: AddonServices, changed: () => void = () => {}) {
    this.manifest = manifest; this.port = port; this.services = services; this.changed = changed;
    port.onmessage = ({ data }) => { void this.receive(data); };
  }

  private get dataPath() { return `${ADDONS_FOLDER}/${this.manifest.id}/data.json`; }

  private async receive(data: any) {
    if (!data || typeof data !== 'object') return;
    if (data.type === 'loaded') { this.loadedResolve(!data.failed); return; }
    if (data.type === 'error') { this.problems.push(String(data.message)); this.changed(); return; }
    if (data.type === 'done' || data.type === 'unloaded') { this.finished.get(data.ticket ?? -1)?.(); this.finished.delete(data.ticket ?? -1); if (!this.finished.size) this.dialog?.abort(); return; }
    if (data.type !== 'call' || typeof data.id !== 'number') return;
    try {
      const value = await this.answer(String(data.method), Array.isArray(data.args) ? data.args : []);
      if (!this.stopped) this.port.postMessage({ type: 'result', id: data.id, value });
    } catch (error) {
      if (!this.stopped) this.port.postMessage({ type: 'result', id: data.id, error: error instanceof Error ? error.message : String(error) });
    }
  }

  private async answer(method: string, args: unknown[]): Promise<unknown> {
    const { services, manifest } = this;
    switch (method) {
      case 'commands.add': {
        const { id, name } = (args[0] ?? {}) as { id?: string; name?: string };
        if (typeof id !== 'string' || !ADDON_ID.test(id)) throw new AddonError('A command ID must be lower-case letters, digits and hyphens.');
        const key = `${manifest.id}:${id}`;
        this.commands.set(key, { id: key, addon: manifest.id, name: text(name, 80) || id });
        this.changed();
        return key;
      }
      case 'commands.remove':
        this.commands.delete(`${manifest.id}:${String(args[0])}`); this.changed(); return null;
      case 'templates.add': {
        const template = (args[0] ?? {}) as Record<string, unknown>;
        const id = template.id, name = text(template.name, 80), kind = template.kind;
        const markdown = typeof template.markdown === 'string' ? template.markdown.replace(/\r\n?/g, '\n') : '';
        if (typeof id !== 'string' || !ADDON_ID.test(id) || !name || typeof kind !== 'string' || !TEMPLATE_KINDS.has(kind)) {
          throw new AddonError('A template needs an ID, a name and a card type (quick, research or zettel).');
        }
        if (markdown.length > 32 * 1024 || !/^# [^\n]*\S/.test(markdown)) throw new AddonError('A template must begin with a Markdown title and be at most 32 KB.');
        const key = `addon:${manifest.id}:${id}`;
        this.templates.set(key, { key, addon: manifest.id, name, kind: kind as AddonTemplate['kind'], markdown });
        this.changed();
        return key;
      }
      case 'files.openDocument':
      case 'files.saveDocument':
      case 'files.openXlsx':
      case 'files.saveXlsx':
      case 'files.openCsv':
      case 'files.saveCsv': {
        const action = method.slice(6) as 'openCsv' | 'saveCsv' | 'openXlsx' | 'saveXlsx' | 'openDocument' | 'saveDocument';
        if (manifest.apiVersion !== 2 || !manifest.permissions?.files?.includes(action)) throw new AddonError('File access was not declared.');
        if (!services.file || this.dialog || !this.finished.size || this.stopping || this.stopped || this.requesting) throw new AddonError('File access requires an active command on a supported platform.');
        this.requesting = true;
        this.dialog = new AbortController();
        try { return await services.file(manifest, action, args[0], this.dialog.signal); }
        finally { this.dialog = undefined; this.requesting = false; }
      }
      case 'tables.blocks': {
        const markdown = args[0];
        if (manifest.apiVersion !== 2 || typeof markdown !== 'string' || markdown.length > 1048576) throw new AddonError('Provide a card of at most 1 MB in API 2.');
        return parseBlocks(markdown).filter(block => block.kind === 'table' || block.kind === 'habits')
          .map(block => markdown.slice(block.from, block.to));
      }
      case 'tables.parse': {
        if (manifest.apiVersion !== 2) throw new AddonError('Table parsing requires API 2.');
        const markdown = args[0];
        if (typeof markdown !== 'string' || markdown.length > 1048576) {
          throw new AddonError('Provide a Markdown table of at most 1048576 characters.');
        }
        // The editor pads short rows to the header width. Bound that expansion.
        const lines = markdown.trim().split('\n');
        if (lines.length * lines[0].split('|').length > 100000) {
          throw new AddonError('Too many table cells.');
        }
        return parseTable(markdown);
      }
      case 'network.get': {
        if (manifest.apiVersion !== 2) throw new AddonError('Network access requires API 2.');
        if (this.stopping || this.stopped) throw new AddonError('The add-on is stopping.');
        const url = addonNetworkURL(args[0], manifest.permissions?.network ?? []);
        if (services.accountGet && manifest.permissions?.credential) {
          if (!this.finished.size || this.dialog || this.requesting) throw new AddonError('Account access requires an active command.');
          this.requesting = true;
          this.dialog = new AbortController();
          try { return await services.accountGet(manifest, url.href, this.dialog.signal); }
          finally { this.dialog = undefined; this.requesting = false; }
        }
        if (!services.networkGet) throw new AddonError('Add-on networking is unavailable on this platform.');
        if (this.requesting) throw new AddonError('Wait for the current add-on request to finish.');
        this.requesting = true;
        try { return await services.networkGet(manifest, url.href); }
        finally { this.requesting = false; }
      }
      case 'vault.query':
        if (manifest.apiVersion !== 2 || !services.queryCards) throw new AddonError('Card queries require API 2 and an open index.');
        return services.queryCards(args[0]);
      case 'vault.list': return services.listCards();
      case 'vault.read': {
        if (typeof args[0] !== 'string' || args[0].split('/')[0] === NOTEBAUER_FOLDER || args[0].split('/').some(part => part.startsWith('.'))) throw new AddonError('That path is not a card in the vault.');
        return services.readCard(args[0]);
      }
      case 'vault.create': return services.createCard(cardPath(args[0]), String(args[1] ?? ''));
      case 'vault.replace':
        if (manifest.apiVersion !== 2 || typeof args[1] !== 'string' || typeof args[2] !== 'string') throw new AddonError('Provide expected and new content in API 2.');
        return services.modifyCard(cardPath(args[0]), args[2], args[1]);
      case 'vault.modify': return services.modifyCard(cardPath(args[0]), String(args[1] ?? ''));
      case 'data.load': {
        if (!(await services.fs.stat(this.dataPath))) return null;
        try { return JSON.parse(await services.fs.readText(this.dataPath)); } catch { return null; }
      }
      case 'data.save': {
        const json = JSON.stringify(args[0] ?? null, null, 2);
        if (json === undefined || json.length > MAX_ADDON_DATA) throw new AddonError('Add-on data must be JSON of at most 1 MB.');
        await services.fs.writeText(this.dataPath, json + '\n');
        return null;
      }
      case 'ui.prompt': {
        if (manifest.apiVersion !== 2 || !services.prompt) throw new AddonError('Add-on prompts require API 2 and a supported platform.');
        if (this.stopping || this.stopped || !this.finished.size || this.dialog) throw new AddonError('Prompts need an active command and no other dialog.');
        const label = text(args[0], 120);
        const choices = args[1];
        if (!label || (choices !== undefined && (!Array.isArray(choices) || !choices.length || choices.length > 50))) {
          throw new AddonError('Provide a prompt and optionally 1 to 50 choices.');
        }
        const options = choices === undefined ? undefined : Array.from(choices as unknown[], choice => text(choice, 300));
        if (options?.some(option => !option)) throw new AddonError('Empty choice.');
        this.dialog = new AbortController();
        try { return await services.prompt(manifest, label, options, this.dialog.signal); }
        finally { this.dialog = undefined; }
      }
      case 'ui.notice': services.notice(manifest, text(args[0], 300)); return null;
      default: throw new AddonError(`“${method}” is not part of the add-on API.`);
    }
  }

  /** Waits for the add-on's code (given to the worker as addonScript) to load; false if it failed. */
  start(timeout = 10_000): Promise<boolean> {
    const timer = setTimeout(() => { this.problems.push('The add-on took too long to load.'); this.loadedResolve(false); }, timeout);
    return this.loaded.finally(() => clearTimeout(timer));
  }

  /** Runs one of its commands; resolves when the command has finished (or after a minute). */
  run(commandId: string, timeout = 60_000): Promise<void> {
    if (this.stopped || !this.commands.has(commandId)) return Promise.resolve();
    const ticket = ++this.ticket;
    const short = commandId.slice(this.manifest.id.length + 1);
    return new Promise(resolve => {
      const timer = setTimeout(() => { this.finished.delete(ticket); if (!this.finished.size) this.dialog?.abort(); resolve(); }, timeout);
      this.finished.set(ticket, () => { clearTimeout(timer); resolve(); });
      this.port.postMessage({ type: 'command', id: short, ticket });
    });
  }

  /** Tells the add-on about something that happened (one of ADDON_EVENTS; other names are ignored). */
  emit(name: string, payload: unknown) {
    if (!(ADDON_EVENTS as readonly string[]).includes(name)) return;
    if (!this.stopped) this.port.postMessage({ type: 'event', name, payload });
  }

  /** Lets the add-on run its onunload (for up to a second), then ends the worker. */
  async stop(grace = 1000) {
    if (this.stopped || this.stopping) return;
    this.stopping = true;
    this.dialog?.abort();
    const ticket = -1;
    await new Promise<void>(resolve => {
      const timer = setTimeout(resolve, grace);
      this.finished.set(ticket, () => { clearTimeout(timer); resolve(); });
      this.port.postMessage({ type: 'unload' });
    });
    this.stopped = true;
    this.port.terminate();
    this.commands.clear();
    this.templates.clear();
    this.changed();
  }
}
