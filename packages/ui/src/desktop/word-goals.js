// Writing goals: a manuscript's word goal and per-section goals live in its front matter
// (word_goal: 80000, section_goals: {"Chapter One": 6000}), so they travel with the file; the
// daily target and today's starting counts stay on this computer.

import { manuscriptOutline, wordCount } from './app-layout.js';

const FRONT = /^(?:﻿)?---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
const WORD_GOAL = /^word_goal:[ \t]*([0-9]+)[ \t]*\r?$/m;
const SECTION_GOALS = /^section_goals:[ \t]*(\{.*\})[ \t]*\r?$/m;

/** Words in each section, its subsections included (a chapter counts its sections): Map key → words. */
export function sectionWordCounts(text, sections = manuscriptOutline(text)) {
  const lines = text.split('\n');
  const counts = new Map();
  sections.forEach((section, index) => {
    const next = sections.slice(index + 1).find(other => other.level <= section.level);
    const body = lines.slice(section.line, next ? next.line - 1 : lines.length).join('\n');
    counts.set(section.key, wordCount(body));
  });
  return counts;
}

/** { manuscript: number | null, sections: { [title]: number } } from the front matter. */
export function readGoals(text) {
  const front = FRONT.exec(text)?.[1] ?? '';
  const manuscript = Number(WORD_GOAL.exec(front)?.[1] ?? 0) || null;
  let sections = {};
  try {
    const parsed = JSON.parse(SECTION_GOALS.exec(front)?.[1] ?? '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      sections = Object.fromEntries(Object.entries(parsed).filter(([, goal]) => Number.isInteger(goal) && goal > 0));
    }
  } catch { /* a hand-edited line that isn't JSON: no section goals */ }
  return { manuscript, sections };
}

function setLine(text, pattern, line) {
  const front = FRONT.exec(text);
  if (!front) return line ? `---\n${line}\n---\n${text}` : text;
  const block = front[1];
  const next = pattern.test(block)
    ? (line ? block.replace(pattern, line) : block.replace(new RegExp(pattern.source + '\\n?', 'm'), '').replace(/\n$/, ''))
    : line ? `${block}\n${line}` : block;
  if (!next.trim()) return text.slice(front[0].length); // nothing left: no empty front matter
  const start = front[0].indexOf(front[1]);
  return text.slice(0, start) + next + text.slice(start + block.length);
}

/** The text with the manuscript goal set (0 or null removes it). */
export function withManuscriptGoal(text, goal) {
  return setLine(text, WORD_GOAL, goal > 0 ? `word_goal: ${Math.round(goal)}` : '');
}

/** The text with one section's goal set by its heading title (0 or null removes it). */
export function withSectionGoal(text, title, goal) {
  const sections = { ...readGoals(text).sections };
  if (goal > 0) sections[title] = Math.round(goal); else delete sections[title];
  return setLine(text, SECTION_GOALS, Object.keys(sections).length ? `section_goals: ${JSON.stringify(sections)}` : '');
}

/** A manuscript's words, front matter (goals included) left out. */
export function manuscriptWords(text) {
  const front = FRONT.exec(text);
  return wordCount(front ? text.slice(front[0].length) : text);
}

/** "1,204" */
export const formatWords = count => new Intl.NumberFormat().format(count);

/**
 * Today's words across manuscripts: each manuscript's count when first seen today is its baseline;
 * words written today = the sum of growth since then (cuts don't go below zero).
 */
export function trackToday(store, date, path, words) {
  const fresh = store?.date === date ? store : { date, base: {}, last: {} };
  const next = { date, base: { ...fresh.base }, last: { ...fresh.last, [path]: words } };
  if (!(path in next.base)) next.base[path] = words;
  const today = Object.keys(next.last).reduce((sum, key) => sum + Math.max(0, next.last[key] - (next.base[key] ?? next.last[key])), 0);
  return { store: next, today };
}

/** The smallest edit turning `before` into `after` (goals only touch the front matter), for changeMetadata. */
export function goalEdit(before, after) {
  let end = 0;
  while (end < before.length && end < after.length && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return { from: 0, to: before.length - end, insert: after.slice(0, after.length - end) };
}
