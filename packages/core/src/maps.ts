// Mind-map extras kept beside the boards: quick ideas (text placed straight on a map) and the
// connections that touch them. They live in their own file, .notebauer-maps.json, because Notebauer
// Swift rewrites .kaster-boards.json without fields it doesn't know; cards, their positions and the
// card-to-card connections stay in the boards file, which Swift still shows. Writes name the revision
// they replace, as boards do, so an edit made against an older file is refused.
import { ConflictError, ExistsError, type FileSystem } from './fs.ts';

export const MAPS_FILE = '.notebauer-maps.json';

export interface MapIdea { id: string; text: string; position: [number, number]; color?: string | null; width?: number | null }
export interface MapLink { id: string; from: string; to: string; label?: string | null }
export interface MapExtras { ideas: MapIdea[]; links: MapLink[] }
export interface MapsData { version: 1; maps: Record<string, MapExtras> }
export type MapsRevision = string | null;
export interface MapsSnapshot { data: MapsData; revision: MapsRevision }

const empty = (): MapsData => ({ version: 1, maps: {} });
const stale = () => new Error('Maps changed on disk. Refresh before editing.');

/** Reads only what it understands; anything malformed is dropped rather than failing the whole file. */
export function normalizeMaps(value: unknown): MapsData {
  const data = empty();
  const maps = (value as { maps?: unknown })?.maps;
  if (!maps || typeof maps !== 'object') return data;
  for (const [board, raw] of Object.entries(maps as Record<string, unknown>)) {
    const extras = raw as { ideas?: unknown; links?: unknown };
    const ideas = Array.isArray(extras?.ideas) ? extras.ideas.filter((idea): idea is MapIdea =>
      typeof idea?.id === 'string' && typeof idea.text === 'string' && Array.isArray(idea.position)
      && idea.position.length === 2 && idea.position.every((n: unknown) => Number.isFinite(n))) : [];
    // An idea with no text is one being typed (or abandoned); it isn't kept, nor are its connections.
    const blank = new Set(ideas.filter(idea => !idea.text.trim()).map(idea => idea.id));
    ideas.splice(0, ideas.length, ...ideas.filter(idea => !blank.has(idea.id)));
    const links = Array.isArray(extras?.links) ? extras.links.filter((link): link is MapLink =>
      typeof link?.id === 'string' && typeof link.from === 'string' && typeof link.to === 'string'
      && !blank.has(link.from) && !blank.has(link.to)) : [];
    if (ideas.length || links.length) data.maps[board] = { ideas, links };
  }
  return data;
}

export class MapNotes {
  fs: FileSystem;
  constructor(fs: FileSystem) { this.fs = fs; }

  private async current(): Promise<{ text: string | null }> {
    const info = await this.fs.stat(MAPS_FILE);
    if (!info) return { text: null };
    if (info.kind !== 'file') throw new Error('The maps file is not a regular file.');
    return { text: await this.fs.readText(MAPS_FILE) };
  }

  async read(): Promise<MapsSnapshot> {
    const { text } = await this.current();
    if (text === null) return { data: empty(), revision: null };
    let parsed: unknown = null;
    try { parsed = JSON.parse(text); } catch { throw new Error('The maps file is not valid JSON.'); }
    return { data: normalizeMaps(parsed), revision: text };
  }

  /** Replaces the extras if the file is still at `expected` (its text; null when there was none). */
  async write(expected: MapsRevision, data: MapsData): Promise<MapsSnapshot> {
    const { text: current } = await this.current();
    if (current !== expected) throw stale();
    const clean = normalizeMaps(data);
    const text = JSON.stringify(clean, null, 1) + '\n';
    try {
      await this.fs.writeText(MAPS_FILE, text, current === null ? { createOnly: true } : { expected: current });
    } catch (error) {
      if (error instanceof ConflictError || error instanceof ExistsError) throw stale();
      throw error;
    }
    return { data: clean, revision: text };
  }
}
