// Board pins find cards by path. Swift may write a pin's path in decomposed form (NFD) while Rust
// card ids keep the on-disk form, so pins match on NFC keys. Card ids stay the on-disk paths. When
// two cards share an NFC key (possible on file systems that keep both forms), the path is ambiguous
// and matches neither.

export const pinKey = path => typeof path === 'string' ? path.normalize('NFC') : path;

/** A Map-like lookup from pin paths to cards: `get(path)` and `has(path)`, NFC-insensitive. */
export class PinPaths {
  constructor(entries = []) {
    this.cards = new Map();
    this.ambiguous = new Set();
    for (const [path, card] of entries) {
      const key = pinKey(path);
      if (this.cards.has(key) && this.cards.get(key) !== card) this.ambiguous.add(key);
      else this.cards.set(key, card);
    }
  }
  get(path) {
    const key = pinKey(path);
    return this.ambiguous.has(key) ? undefined : this.cards.get(key);
  }
  has(path) {
    return this.get(path) !== undefined;
  }
}
