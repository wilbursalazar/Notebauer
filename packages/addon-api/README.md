# notebauer add-on API

## Version selection

Omit `apiVersion` or use 1 for existing workers. Set `"apiVersion": 2` for the same calls plus Markdown table parsing and permissioned networking. Pass one Markdown table block. The result is the editor’s header, align and rows arrays, or null for an invalid table. The host rejects inputs over 32,768 UTF-16 code units or an estimated grid above 100,000 cells. Parsing does not write to the vault. Older hosts reject v2 manifests.

## Network access in API v2

Declare exact public hostnames in the manifest, for example `"permissions": { "network": ["openlibrary.org"] }`. A request to a different subdomain requires its own declaration.

Use `const { status, contentType, text } = await nb.network.get('https://openlibrary.org/search.json?q=notebooks')` inside a command. Desktop Notebauer asks for approval before contacting the host. Each approval covers one GET. The worker receives the status, content type, and UTF-8 body. Check the status before parsing the body.

Requests use standard-port HTTPS, with a 15-second timeout and a 2 MB response limit. Redirects, private addresses, URL credentials, and compressed responses are rejected. The broker sends no browser cookies. The Capacitor shells still need the add-on runtime and native transport.

## Community add-ons

Community add-ons work like Obsidian's plugins, but run apart from the app.

- **Where:** `<vault>/Notebauer/Add-ons/<id>/`, holding `manifest.json` and `main.js`. The folder name must match the manifest's `id`.
- **Switching on:** Settings ▸ Add-ons. First turn on community add-ons (off by default, and stored on each device, not in the vault). Then switch each add-on on. Which add-ons are on is saved in `.notebauer/community-addons.json`.
- **Sandbox:** `main.js` runs in a Web Worker. It has no DOM, no Node, no Electron, no direct network and no `importScripts` from elsewhere. The window's security policy covers its workers. It reaches notebauer only through the `notebauer` object described in `notebauer.d.ts`. Any other call is refused.
- **Writes:** only Markdown cards (`.md`) in the vault, outside hidden folders. Each add-on also has its own settings file, `data.json` in its folder, of at most 1 MB.
- **Size:** `main.js` may be at most 2 MB.

```json
{ "id": "word-count", "name": "Word Count", "version": "1.0.0", "author": "You", "description": "Counts the words in the vault." }
```

```js
module.exports = {
  async onload(nb) {
    await nb.commands.add({ id: 'count', name: 'Count Words', callback: async () => {
      let words = 0;
      for (const card of await nb.vault.list()) words += (await nb.vault.read(card.path)).split(/\s+/).filter(Boolean).length;
      await nb.ui.notice(`${words} words`);
    } });
    await nb.templates.add({ id: 'meeting', name: 'Meeting', kind: 'quick', markdown: '# Meeting\n\n- ' });
  },
};
```

You can also call `notebauer` at the top level of `main.js` without `module.exports`.

Run a command with ⌘⇧P (Add-on Commands) or from its button in Settings ▸ Add-ons.

## Events

`nb.events.on(name, callback)` returns a function that stops listening. Paths are relative to the vault.

| Event | Payload | When |
| --- | --- | --- |
| `card-saved` | `{ path }` | A card is saved in notebauer. |
| `card-created` | `{ path }` | A new card is written (New Card, Quick Capture, templates). |
| `card-moved` | `{ from, to }` | A card is renamed or moved to another folder. |
| `card-deleted` | `{ path }` | A card is moved to the Trash. |

## Stability

Version 1 is stable: calls and events may be added, never changed or removed. A test in `packages/core` (`addons.test.ts`) fails if `notebauer.d.ts` and what the worker actually offers ever differ.
