const { randomInt } = require('node:crypto');

const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
const { cardID } = require('./card-number.mjs');

function nextLetters(value) {
  const tail = /z*$/i.exec(value)[0];
  const prefix = value.slice(0, value.length - tail.length).toLowerCase();
  const next = prefix ? prefix.slice(0, -1) + String.fromCharCode(prefix.charCodeAt(prefix.length - 1) + 1) : 'a';
  const result = next + 'a'.repeat(tail.length);
  return value === value.toUpperCase() ? result.toUpperCase() : result;
}

function newZettelID(existing, parent, direction) {
  const used = new Set(existing.filter(Boolean).map(value => value.toLowerCase()));
  if (!direction) {
    const usedRoots = new Set([...used].map(value => /^(\d+)(?:$|[/a-z])/.exec(value)?.[1]).filter(Boolean));
    let root = 1;
    while (usedRoots.has(String(root))) root++;
    return String(root);
  }
  if (!parent) throw new Error('The selected card needs an ID.');
  if (direction === 'branch') {
    if (/[a-z]$/i.test(parent)) {
      let number = 1;
      while (used.has(`${parent}${number}`.toLowerCase())) number++;
      return `${parent}${number}`;
    }
    const prefix = /\d$/.test(parent) ? parent : `${parent}-`;
    let letters = 'a';
    while (used.has((prefix + letters).toLowerCase())) letters = nextLetters(letters);
    return prefix + letters;
  }
  if (direction !== 'continue') throw new Error('Unsupported card sequence action.');
  const suffix = /(?:\d+|[a-z]+)$/i.exec(parent)?.[0];
  if (!suffix) throw new Error('This card ID cannot be continued automatically.');
  const prefix = parent.slice(0, -suffix.length);
  let next = suffix;
  do {
    next = /^\d/.test(next) ? String(BigInt(next) + 1n).padStart(next.length, '0') : nextLetters(next);
  } while (used.has((prefix + next).toLowerCase()));
  return prefix + next;
}

function newUID() {
  return Array.from({ length: 8 }, () => alphabet[randomInt(alphabet.length)]).join('');
}

module.exports = { cardID, newUID, newZettelID };
