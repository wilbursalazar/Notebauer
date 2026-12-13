// Runs the vault's community add-ons (core/addons.ts), each in its own Worker made from a blob URL.
// The page's security policy applies to those workers, so an add-on has no network and can load
// no other script; it has no DOM, no Node and no Electron, only the add-on API the host answers.
// Community add-ons stay off until the person turns them on (as Obsidian's Restricted mode), and that
// choice is kept on this device, not in the vault, so a vault from elsewhere can't turn code on.
import { AddonHost, addonScript, ensureAddonsFolder, listAddons, readAddonCode, removeAddon, setAddonEnabled } from '@notebauer/core/addons.ts';

export const COMMUNITY_ADDONS_KEY = 'notebauer-community-addons';

function browserWorker(script) {
  const url = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }));
  const worker = new Worker(url, { name: 'notebauer-addon' });
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return worker;
}

/**
 * services(fs) gives the vault calls (listCards, readCard, createCard, modifyCard, notice);
 * changed({ commands, templates }) is told whenever the add-ons' commands or templates change.
 */
/**
 * builtIns: add-ons that ship inside the app as part of a feature (Flashcards' Anki tools). They run in the
 * same worker sandbox, but start when their feature is on (on()), not with the community add-ons switch,
 * and never appear among the vault's add-ons.
 */
export function addonRuntime({ services, changed = () => {}, storage = globalThis.localStorage, makeWorker = browserWorker, builtIns = [] }) {
  let fs = null;
  const hosts = new Map();
  // A reload replaces the map. A toggle supersedes pending reads for just that ID.
  let changes = new Map();
  const failures = new Map();

  const allowed = () => storage?.getItem(COMMUNITY_ADDONS_KEY) === 'on';
  const contributions = () => ({
    commands: [...hosts.values()].flatMap(host => [...host.commands.values()].map(command => ({ ...command, addonName: host.manifest.name }))),
    templates: [...hosts.values()].flatMap(host => [...host.templates.values()]),
  });
  const announce = () => changed(contributions());

  const builtIn = id => builtIns.find(item => item.manifest.id === id);
  async function start(manifest, change) {
    const current = changes;
    const own = builtIn(manifest.id);
    const valid = () => changes === current && current.get(manifest.id) === change && (own ? own.on() : allowed());
    if (!valid() || hosts.has(manifest.id)) return;
    const opened = fs;
    failures.delete(manifest.id);
    try {
      const code = own ? own.code : await readAddonCode(opened, manifest.id, manifest);
      if (!valid() || hosts.has(manifest.id)) return;
      const host = new AddonHost(manifest, makeWorker(addonScript(code, manifest.apiVersion)), services(opened), announce);
      hosts.set(manifest.id, host);
      if (!(await host.start()) && hosts.get(manifest.id) === host) {
        failures.set(manifest.id, host.problems.join(' ') || 'It did not load.');
        await stop(manifest.id);
      }
    } catch (error) {
      if (!valid()) return;
      failures.set(manifest.id, error instanceof Error ? error.message : String(error));
    }
    announce();
  }

  async function stop(id) {
    const host = hosts.get(id);
    hosts.delete(id);
    if (host) await host.stop();
  }

  async function stopAll() {
    changes = new Map();
    await Promise.all([...hosts.keys()].map(stop));
    announce();
  }

  return {
    allowed,
    contributions,
    /** Stops what was running and starts the enabled add-ons of this vault (when allowed). */
    async open(nextFs) {
      fs = nextFs;
      const stopping = stopAll();
      const current = changes;
      await stopping;
      if (current !== changes) return;
      failures.clear();
      if (!fs) return;
      for (const item of builtIns) if (current === changes && item.on()) await start(item.manifest);
      if (!allowed()) return;
      for (const addon of await listAddons(nextFs)) {
        if (builtIn(addon.manifest.id)) continue;
        if (current !== changes || !allowed()) return;
        if (addon.enabled && !addon.problem) await start(addon.manifest);
      }
    },
    async allow(on) {
      storage?.setItem(COMMUNITY_ADDONS_KEY, on ? 'on' : 'off');
      await this.open(fs);
    },
    async enable(id, on) {
      const current = changes;
      const change = Symbol();
      current.set(id, change);
      await setAddonEnabled(fs, id, on);
      if (changes !== current || current.get(id) !== change) return;
      if (!on) { await stop(id); failures.delete(id); announce(); return; }
      const addon = (await listAddons(fs)).find(item => item.manifest.id === id);
      if (current === changes && addon?.enabled && !addon.problem) await start(addon.manifest, change);
    },
    reload() { return this.open(fs); },
    /** Starts or stops the built-in add-ons after their feature was switched on or off. */
    async refreshBuiltIns() {
      if (!fs) return;
      for (const item of builtIns) {
        if (item.on() && !hosts.has(item.manifest.id)) { changes.set(item.manifest.id, undefined); await start(item.manifest); }
        else if (!item.on() && hosts.has(item.manifest.id)) { await stop(item.manifest.id); announce(); }
      }
    },
    async remove(id) {
      const opened = fs;
      changes.set(id, Symbol());
      await stop(id);
      if (fs !== opened) throw new Error('The vault changed.');
      failures.delete(id);
      await removeAddon(fs, id);
      announce();
    },
    async state() {
      const addons = fs ? await listAddons(fs) : [];
      return {
        allowed: allowed(),
        addons: addons.map(addon => {
          const host = hosts.get(addon.manifest.id);
          return {
            ...addon,
            running: Boolean(host),
            problem: addon.problem ?? failures.get(addon.manifest.id) ?? host?.problems.at(-1),
            commands: host ? [...host.commands.values()] : [],
          };
        }),
      };
    },
    openFolder() { return ensureAddonsFolder(fs); },
    run(commandId) {
      const host = hosts.get(commandId.slice(0, commandId.indexOf(':')));
      return host ? host.run(commandId) : Promise.resolve();
    },
    emit(name, payload) { for (const host of hosts.values()) host.emit(name, payload); },
    stopAll,
  };
}
