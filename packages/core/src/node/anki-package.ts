// Reads Anki's own deck files (.apkg, .colpkg): a zip holding an SQLite collection and numbered media files.
// Everything it needs (inflate, Zstandard, SQLite) comes with Node, so there is no dependency to carry.
// Two layouts exist: before Anki 2.1.50 the note types and decks are JSON in one row; since then they have
// tables of their own with protobuf settings, and every file inside the zip is compressed again with Zstandard.
import { mkdtemp, open, rm, writeFile, type FileHandle } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { inflateRawSync, zstdDecompressSync } from 'node:zlib';
import type { AnkiNote } from '../anki-import.ts';
import type { ItemState, Schedule } from '../flashcards.ts';

const MAX_COLLECTION = 1024 ** 3, MAX_MEDIA = 100 * 1024 * 1024;
const DAY = 86_400_000;
const damaged = () => new Error('This deck file is damaged or isn’t from Anki. Export it from Anki again.');

interface Entry { method: number; size: number; packed: number; offset: number }

class DeckZip {
  private readonly file: FileHandle;
  readonly entries: Map<string, Entry>;
  private constructor(file: FileHandle, entries: Map<string, Entry>) { this.file = file; this.entries = entries; }

  static async open(path: string): Promise<DeckZip> {
    const file = await open(path, 'r');
    try {
      const { size } = await file.stat();
      const tail = Buffer.alloc(Math.min(size, 65_557));
      await file.read(tail, 0, tail.length, size - tail.length);
      const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
      if (end < 0 || end + 22 > tail.length) throw damaged();
      const length = tail.readUInt32LE(end + 12), start = tail.readUInt32LE(end + 16);
      if (start === 0xffffffff) throw new Error('This deck file is over 4 GB, which is more than Notebauer can read.');
      if (start + length > size) throw damaged();
      const list = Buffer.alloc(length);
      await file.read(list, 0, length, start);
      const entries = new Map<string, Entry>();
      for (let at = 0; at + 46 <= length && list.readUInt32LE(at) === 0x02014b50;) {
        const name = list.readUInt16LE(at + 28);
        entries.set(list.toString('utf8', at + 46, at + 46 + name), {
          method: list.readUInt16LE(at + 10), packed: list.readUInt32LE(at + 20), size: list.readUInt32LE(at + 24), offset: list.readUInt32LE(at + 42),
        });
        at += 46 + name + list.readUInt16LE(at + 30) + list.readUInt16LE(at + 32);
      }
      return new DeckZip(file, entries);
    } catch (error) { await file.close(); throw error; }
  }

  async read(name: string, limit: number): Promise<Buffer | null> {
    const entry = this.entries.get(name);
    if (!entry) return null;
    if (entry.packed > limit || entry.size > limit) throw new Error('A file inside this deck is too large to read.');
    const head = Buffer.alloc(30);
    await this.file.read(head, 0, 30, entry.offset);
    if (head.readUInt32LE(0) !== 0x04034b50) throw damaged();
    const data = Buffer.alloc(entry.packed);
    const { bytesRead } = await this.file.read(data, 0, entry.packed, entry.offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28));
    if (bytesRead !== entry.packed) throw damaged();
    if (entry.method === 0) return data;
    if (entry.method !== 8) throw damaged();
    return inflateRawSync(data, { maxOutputLength: limit });
  }

  close() { return this.file.close(); }
}

// ---------- protobuf, as much as these messages use ----------

type Fields = Map<number, Array<number | Buffer>>;
function message(data: Uint8Array): Fields {
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const fields: Fields = new Map();
  let at = 0;
  const varint = () => {
    let value = 0, scale = 1;
    for (;;) {
      if (at >= bytes.length) throw damaged();
      const byte = bytes[at++];
      value += (byte & 127) * scale;
      if (byte < 128) return value;
      scale *= 128;
    }
  };
  while (at < bytes.length) {
    const tag = varint(), field = Math.floor(tag / 8), wire = tag & 7;
    let value: number | Buffer;
    if (wire === 0) value = varint();
    else if (wire === 2) { const size = varint(); if (at + size > bytes.length) throw damaged(); value = bytes.subarray(at, at + size); at += size; }
    else if (wire === 5) { value = bytes.subarray(at, at + 4); at += 4; }
    else if (wire === 1) { value = bytes.subarray(at, at + 8); at += 8; }
    else throw damaged();
    fields.set(field, [...(fields.get(field) ?? []), value]);
  }
  return fields;
}
const text = (fields: Fields, field: number) => { const value = fields.get(field)?.[0]; return Buffer.isBuffer(value) ? value.toString('utf8') : ''; };
const number = (fields: Fields, field: number) => { const value = fields.get(field)?.[0]; return typeof value === 'number' ? value : 0; };

// ---------- the collection ----------

/** Anki's tables sort names by a rule ("unicase") that exists only inside Anki, and SQLite won't read them without
 *  it. This is our own temporary copy, so its schema is told to use SQLite's rule instead (the same length). */
function standardSorting(collection: Buffer): Buffer {
  const copy = Buffer.from(collection), rule = Buffer.from('COLLATE unicase');
  for (let at = copy.indexOf(rule); at >= 0; at = copy.indexOf(rule, at + rule.length)) copy.write('COLLATE nocase ', at, 'latin1');
  return copy;
}

interface NoteType { name: string; cloze: boolean; fields: string[]; templates: Array<{ question: string; answer: string }> }

/** The fields a template shows, in order (conditions show none). On a question, `{{type:…}}` is a box to type in,
 *  not the field itself; on an answer it shows what should have been typed. */
function shown(template: string, fields: string[], answer = false): number[] {
  const out: number[] = [];
  for (const [, inner] of template.matchAll(/\{\{([^{}]+)\}\}/g)) {
    if (/^\s*[#^/]/.test(inner) || !answer && /^\s*type:/i.test(inner)) continue;
    const at = fields.indexOf(inner.slice(inner.lastIndexOf(':') + 1).trim());
    if (at >= 0 && !out.includes(at)) out.push(at);
  }
  return out;
}

const STATES: Record<number, ItemState> = { 1: 'learning', 2: 'review', 3: 'relearning' };

/** Anki's place for a card as FSRS's: its own memory state when FSRS was on, else the interval it had reached. */
function schedule(card: Record<string, unknown>, created: number): Schedule | null {
  const value = (key: string) => Number(card[key]) || 0;
  const state = STATES[value('type')];
  if (!state || !value('reps')) return null;
  let memory: { s?: number; d?: number; lrt?: number } = {};
  try { memory = JSON.parse(String(card.data || '{}')) ?? {}; } catch { /* none */ }
  const days = value('ivl') > 0 ? value('ivl') : 1;
  // A card out in a filtered deck keeps the date it will go back to.
  const raw = value('odue') || value('due');
  const due = raw > 100_000_000 ? raw * 1000 : created + raw * DAY;
  const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));
  return {
    state, due, reps: value('reps'), lapses: value('lapses'), step: 0,
    stability: memory.s && memory.s > 0 ? memory.s : days,
    difficulty: memory.d ? clamp(memory.d, 1, 10) : clamp(5 + (2500 - (value('factor') || 2500)) / 260, 1, 10),
    last: memory.lrt ? memory.lrt * 1000 : due - days * DAY,
  };
}

function readCollection(path: string): AnkiNote[] {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(row => String(row.name)));
    if (!tables.has('notes') || !tables.has('cards') || !tables.has('col')) throw damaged();
    const types = new Map<string, NoteType>(), decks = new Map<string, string>();
    const col = db.prepare('SELECT CAST(crt AS TEXT) AS crt, models, decks FROM col').get() as Record<string, unknown>;
    if (tables.has('notetypes') && tables.has('templates')) {
      for (const row of db.prepare('SELECT CAST(id AS TEXT) AS id, name, config FROM notetypes').all()) {
        types.set(String(row.id), { name: String(row.name), cloze: number(message(row.config as Uint8Array), 1) === 1, fields: [], templates: [] });
      }
      for (const row of db.prepare('SELECT CAST(ntid AS TEXT) AS ntid, ord, name FROM fields').all()) {
        const type = types.get(String(row.ntid));
        if (type) type.fields[Number(row.ord)] = String(row.name);
      }
      for (const row of db.prepare('SELECT CAST(ntid AS TEXT) AS ntid, ord, config FROM templates').all()) {
        const type = types.get(String(row.ntid)), config = message(row.config as Uint8Array);
        if (type) type.templates[Number(row.ord)] = { question: text(config, 1), answer: text(config, 2) };
      }
      for (const row of db.prepare('SELECT CAST(id AS TEXT) AS id, name FROM decks').all()) decks.set(String(row.id), String(row.name).replaceAll('\x1f', '::'));
    } else {
      const models = JSON.parse(String(col.models)) as Record<string, { name: string; type: number; flds: Array<{ name: string; ord: number }>; tmpls: Array<{ qfmt: string; afmt: string; ord: number }> }>;
      const order = <T extends { ord: number }>(list: T[]) => [...list].sort((a, b) => a.ord - b.ord);
      for (const [id, model] of Object.entries(models)) {
        types.set(id, { name: model.name, cloze: model.type === 1, fields: order(model.flds).map(field => field.name),
          templates: order(model.tmpls).map(template => ({ question: template.qfmt, answer: template.afmt })) });
      }
      for (const [id, deck] of Object.entries(JSON.parse(String(col.decks)) as Record<string, { name: string }>)) decks.set(id, deck.name);
    }
    const columns = new Set(db.prepare('PRAGMA table_info(cards)').all().map(row => String(row.name)));
    const cards = new Map<string, Array<Record<string, unknown>>>();
    const created = Number(col.crt) * 1000;
    for (const card of db.prepare(`SELECT CAST(nid AS TEXT) AS nid, CAST(CASE WHEN odid > 0 THEN odid ELSE did END AS TEXT) AS deck,
      ord, type, due, ivl, factor, reps, lapses, odue${columns.has('data') ? ', data' : ''} FROM cards`).iterate()) {
      const list = cards.get(String(card.nid));
      if (list) list.push(card); else cards.set(String(card.nid), [card]);
    }
    const notes: AnkiNote[] = [];
    for (const row of db.prepare('SELECT CAST(id AS TEXT) AS id, CAST(mid AS TEXT) AS mid, guid, tags, flds FROM notes').iterate()) {
      const type = types.get(String(row.mid)) ?? { name: '', cloze: false, fields: [], templates: [] };
      const own = (cards.get(String(row.id)) ?? []).sort((a, b) => Number(a.ord) - Number(b.ord));
      const note: AnkiNote = {
        guid: String(row.guid), type: type.name, html: true, tags: String(row.tags), deck: decks.get(String(own[0]?.deck)) ?? '',
        fields: String(row.flds).split('\x1f').map((value, i) => ({ name: type.fields[i] ?? '', value })),
      };
      if (!type.cloze && type.templates.length) {
        const [first, second] = type.templates;
        const front = shown(first.question, type.fields);
        if (front.length) note.front = front;
        note.typed = /\{\{\s*type:/i.test(first.question);
        const turned = second ? shown(second.question, type.fields) : [];
        note.reverse = turned.length > 0 && !turned.some(field => front.includes(field)) && own.some(card => Number(card.ord) === 1);
      }
      if (type.templates.length) {
        const back = [...new Set(type.templates.flatMap(template => template ? [...shown(template.answer, type.fields, true), ...shown(template.question, type.fields)] : []))];
        if (back.length) note.back = back;
      }
      const schedules: Record<number, Schedule> = {};
      for (const card of own) { const at = schedule(card, created); if (at) schedules[Number(card.ord)] = at; }
      if (Object.keys(schedules).length) note.schedules = schedules;
      notes.push(note);
    }
    return notes;
  } catch (error) {
    throw error instanceof SyntaxError || (error as { code?: string }).code === 'ERR_SQLITE_ERROR' ? damaged() : error;
  } finally { db.close(); }
}

export interface AnkiPackage { notes: AnkiNote[]; media: string[]; readMedia(name: string): Promise<Uint8Array | null>; close(): Promise<void> }

export async function readAnkiPackage(path: string): Promise<AnkiPackage> {
  const zip = await DeckZip.open(path);
  try {
    // The oldest name always comes along too, holding one note that says "please update"; the newest has the deck.
    const name = ['collection.anki21b', 'collection.anki21', 'collection.anki2'].find(entry => zip.entries.has(entry));
    if (!name) throw damaged();
    const modern = name === 'collection.anki21b';
    const unpack = (data: Buffer, limit: number) => modern ? zstdDecompressSync(data, { maxOutputLength: limit }) : data;
    const folder = await mkdtemp(join(tmpdir(), 'notebauer-anki-'));
    let notes: AnkiNote[];
    try {
      const file = join(folder, 'collection.db');
      await writeFile(file, standardSorting(unpack((await zip.read(name, MAX_COLLECTION))!, MAX_COLLECTION)), { mode: 0o600 });
      notes = readCollection(file);
    } finally { await rm(folder, { recursive: true, force: true }); }
    const media = new Map<string, string>();
    const list = await zip.read('media', MAX_MEDIA);
    if (list?.length) {
      if (modern) {
        (message(unpack(list, MAX_MEDIA)).get(1) ?? []).forEach((entry, i) => {
          if (!Buffer.isBuffer(entry)) return;
          const fields = message(entry);
          media.set(text(fields, 1), String(fields.has(255) ? number(fields, 255) : i));
        });
      } else for (const [entry, title] of Object.entries(JSON.parse(list.toString('utf8')) as Record<string, string>)) media.set(title, entry);
    }
    return {
      notes, media: [...media].filter(([, entry]) => zip.entries.has(entry)).map(([title]) => title),
      async readMedia(title) {
        const entry = media.get(title);
        const data = entry === undefined ? null : await zip.read(entry, MAX_MEDIA);
        return data && new Uint8Array(unpack(data, MAX_MEDIA));
      },
      close: () => zip.close(),
    };
  } catch (error) {
    await zip.close();
    throw error instanceof SyntaxError || /^(ERR_ZSTD|ZSTD|Z_)/.test(String((error as { code?: string }).code)) ? damaged() : error;
  }
}
