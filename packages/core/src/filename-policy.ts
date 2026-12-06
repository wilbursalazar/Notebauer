// Swift's filename policy (NotebauerVault.generatedFilename / matchesGeneratedName / filenamePolicy,
// CardStore's save and ContentView.followSavedTitle). Every saved Markdown card records in its
// frontmatter whether its filename follows its title ("kaster_filename: automatic") or was chosen
// ("kaster_filename: explicit"). Only automatic cards are renamed when their title changes.
import { cleanTitle } from './drafts.ts';
import { authoredTitle, cardId } from './text.ts';

export type FilenamePolicy = 'automatic' | 'explicit';

const leaf = (id: string) => id.slice(id.lastIndexOf('/') + 1);
const stemOf = (id: string) => leaf(id).replace(/\.[^.]*$/, '');
const isOpening = (line: string) => /^---[ \t]*$/.test(line);
const isClosing = (line: string) => /^(?:---|\.\.\.)[ \t]*$/.test(line);
const safeId = (text: string) => { try { return cardId(text); } catch { return null; } };

/** One frontmatter field's value (Swift's NotebauerFrontmatter.value): quotes removed, empty is null. */
export function frontmatterValue(key: string, text: string): string | null {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  if (!isOpening(lines[0] ?? '')) return null;
  for (let index = 1; index < lines.length; index++) {
    const line = lines[index];
    if (isClosing(line)) return null;
    if (!line.startsWith(`${key}:`)) continue;
    let value = line.slice(key.length + 1).trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) value = value.slice(1, -1);
    // Swift reads the first match only if the header is closed.
    return lines.slice(index + 1).some(isClosing) ? (value || null) : null;
  }
  return null;
}

/**
 * Sets one field (Swift's NotebauerFrontmatter.setting): replaces the line, or adds it before the
 * closing "---", or adds a header when there is none. An unterminated header is left alone.
 */
export function settingField(key: string, value: string, text: string): string {
  const bom = text.startsWith('﻿') ? '﻿' : '';
  const body = text.slice(bom.length);
  const newline = body.includes('\r\n') ? '\r\n' : '\n';
  const lines = body.split(newline);
  const line = `${key}: ${value}`;
  if (!isOpening(lines[0] ?? '')) return `${bom}---${newline}${line}${newline}---${newline}${body}`;
  const end = lines.findIndex((entry, index) => index > 0 && isClosing(entry));
  if (end < 0) return text;
  const existing = lines.slice(1, end).findIndex(entry => entry.startsWith(`${key}:`));
  if (existing >= 0) lines[existing + 1] = line;
  else lines.splice(end, 0, line);
  return bom + lines.join(newline);
}

/** The name the card's title gives it; a card whose file starts with its ID ("21-3a-") keeps that prefix. */
export function generatedFilename(id: string, text: string): string | null {
  const title = authoredTitle(text, false);
  const clean = title ? cleanTitle(title) : '';
  if (!clean) return null;
  const name = `${clean}.md`;
  const number = safeId(text);
  if (number) {
    const prefix = `${number.replace(/[/,]/g, '-')}-`;
    if (stemOf(id).startsWith(prefix)) return prefix + name;
  }
  return name;
}

/** Whether the file has that name, or that name with " 2", " 3"… (Swift's uniqueURL suffixes). */
export function matchesGeneratedName(id: string, name: string): boolean {
  const current = stemOf(id);
  const base = name.replace(/\.[^.]*$/, '');
  if (current === base) return true;
  if (!current.startsWith(`${base} `)) return false;
  const suffix = current.slice(base.length + 1);
  return /^[1-9][0-9]*$/.test(suffix) && Number(suffix) >= 2;
}

/** The card's recorded policy; older files adopt automatic naming when their title matches their name. */
export function filenamePolicy(id: string, previous: string): string {
  const recorded = frontmatterValue('kaster_filename', previous);
  if (recorded) return recorded;
  const name = generatedFilename(id, previous);
  return name && matchesGeneratedName(id, name) ? 'automatic' : 'explicit';
}

/** The text a save writes: the policy recorded (Swift's CardStore with trackCardFilename). */
export function withFilenamePolicy(text: string, policy: string): string {
  return settingField('kaster_filename', policy, text);
}

/**
 * Where an automatic card's file should go after a save, or null when it stays (explicit, already
 * named for its title, or no usable title). The caller makes the name unique and moves the file.
 */
export function titleFollowingName(id: string, text: string): string | null {
  if (frontmatterValue('kaster_filename', text) !== 'automatic') return null;
  const name = generatedFilename(id, text);
  return name && !matchesGeneratedName(id, name) ? name : null;
}
