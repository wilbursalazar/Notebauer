// The colour labels cards, folders and your writing share. A card's or document's colour is in its file; a folder's
// (a manuscript is a folder) is kept on this device.
export const CARD_COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple'];

const key = vaultKey => `folder-colour-labels:${vaultKey}`;

export function readFolderLabels(vaultKey) {
  try {
    const stored = JSON.parse(localStorage.getItem(key(vaultKey)) ?? '{}');
    return Object.fromEntries(Object.entries(stored).filter(([, label]) => CARD_COLORS.includes(label)));
  } catch { return {}; }
}

export function writeFolderLabels(vaultKey, labels) { localStorage.setItem(key(vaultKey), JSON.stringify(labels)); }

/** The labels after a folder is moved or renamed: its own and those inside it follow it. */
export function movedFolderLabels(labels, from, to) {
  return Object.fromEntries(Object.entries(labels).map(([path, label]) =>
    [path === from || path.startsWith(`${from}/`) ? to + path.slice(from.length) : path, label]));
}

/** The menu of colours: the one it has is checked, and No Colour takes it off. */
export const colorItems = (current, choose) => [
  ...CARD_COLORS.map(name => ({ label: name[0].toUpperCase() + name.slice(1), color: name, checked: current === name, run: () => choose(name) })),
  { label: 'No Colour', disabled: !current, run: () => choose(null) },
];
