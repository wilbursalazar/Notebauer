// Quick capture (Swift's QuickCapture): the panel opened from any app with the capture shortcut
// writes a Quick card straight into the vault, with a permanent uid, the title as its heading and
// the thought below.
import { cleanTitle, Drafts, InputError, newUid, setField } from './drafts.ts';
import type { Card, Vault } from './vault.ts';

const UID = /^uid:[^\r\n]*/m;
const pad = (value: number) => String(value).padStart(2, '0');
// Swift's isNewline characters, built from a string (type stripping rewrites line-separator escapes in literals).
const NEWLINE = new RegExp('\\r\\n|[\\n\\r\\v\\f\\u0085\\u2028\\u2029]');

/** The title used: the one typed, else the thought's first line (80 characters at most), else the time. */
export function captureTitle(title: string, body: string, now: Date = new Date()): string {
  const typed = title.trim();
  if (typed) return typed;
  const firstLine = (body.split(NEWLINE).find(line => line.length > 0) ?? '').replace(/^[ \t]+|[ \t]+$/g, '');
  if (firstLine) {
    const characters = [...firstLine];
    return characters.length > 80 ? `${characters.slice(0, 80).join('').replace(/^[ \t]+|[ \t]+$/g, '')}…` : firstLine;
  }
  return `Quick note ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}.${pad(now.getMinutes())}`;
}

/** The card's Markdown: a uid, the title as its heading, then the thought. */
export function captureMarkdown(title: string, body: string, uid: string = newUid()): string {
  const heading = title.split(/\r\n|[\n\r]/).join(' ').replace(/^[ \t]+|[ \t]+$/g, '');
  const text = body.trim();
  return setField(`# ${heading}\n${text ? `\n${text}\n` : ''}`, UID, `uid: ${uid}`);
}

/** Writes Quick/<Title>.md ("<Title> 2.md"… when taken) and returns the card. */
export async function saveCapture(vault: Vault, title: string, body: string, now: Date = new Date()): Promise<Card> {
  if (!(title + body).trim()) throw new InputError('Type a title or a thought first.');
  const heading = captureTitle(title, body, now);
  const name = cleanTitle(heading);
  if (!name) throw new InputError('Type a title or a thought first.');
  return new Drafts(vault).publish('Quick', name, captureMarkdown(heading, body), true, false);
}
