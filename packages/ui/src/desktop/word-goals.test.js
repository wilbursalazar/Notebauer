import assert from 'node:assert/strict';
import test from 'node:test';
import { manuscriptWords, readGoals, sectionWordCounts, trackToday, withManuscriptGoal, withSectionGoal } from './word-goals.js';

const book = '# The Book\n\nOne two three.\n\n## Chapter One\n\nFour five six seven.\n\n### A Scene\n\nEight nine.\n\n## Chapter Two\n\nTen.\n';

test('a section counts its own words and its subsections, not its heading', () => {
  const counts = sectionWordCounts(book);
  // Everything under it: 3 + "Chapter One" 2 + 4 + "A Scene" 2 + 2 + "Chapter Two" 2 + 1.
  assert.equal(counts.get('The Book'), 16);
  assert.equal(counts.get('Chapter One'), 4 + 2 + 2);              // "A Scene" heading words count inside the chapter
  assert.equal(counts.get('A Scene'), 2);
  assert.equal(counts.get('Chapter Two'), 1);
});

test('goals are written to and read from the front matter, and removed cleanly', () => {
  let text = withManuscriptGoal(book, 80000);
  assert.ok(text.startsWith('---\nword_goal: 80000\n---\n# The Book'));
  text = withSectionGoal(text, 'Chapter One', 6000);
  text = withSectionGoal(text, 'Chapter Two', 4000.4);
  assert.deepEqual(readGoals(text), { manuscript: 80000, sections: { 'Chapter One': 6000, 'Chapter Two': 4000 } });
  text = withSectionGoal(text, 'Chapter One', 0);
  text = withManuscriptGoal(text, 90000);
  assert.deepEqual(readGoals(text), { manuscript: 90000, sections: { 'Chapter Two': 4000 } });
  text = withSectionGoal(withManuscriptGoal(text, 0), 'Chapter Two', null);
  assert.equal(text, book);
  assert.deepEqual(readGoals('---\nsection_goals: {oops\n---\n# A\n'), { manuscript: null, sections: {} });
});

test('existing front matter is kept', () => {
  const text = withSectionGoal('---\nuid: abc\n---\n# A\n', 'A', 500);
  assert.equal(text, '---\nuid: abc\nsection_goals: {"A":500}\n---\n# A\n');
});

test("today's words: growth since each manuscript was first seen today; a new day starts over", () => {
  let state = trackToday(null, '2026-12-13', 'Manuscripts/A.md', 1000);
  assert.equal(state.today, 0);
  state = trackToday(state.store, '2026-12-13', 'Manuscripts/A.md', 1250);
  state = trackToday(state.store, '2026-12-13', 'Manuscripts/B.md', 300);
  state = trackToday(state.store, '2026-12-13', 'Manuscripts/B.md', 350);
  assert.equal(state.today, 300);
  state = trackToday(state.store, '2026-12-13', 'Manuscripts/A.md', 900); // cut below the morning's count
  assert.equal(state.today, 50);
  state = trackToday(state.store, '2026-12-14', 'Manuscripts/A.md', 900);
  assert.equal(state.today, 0);
});

test("goals in the front matter don't count as words", () => {
  assert.equal(manuscriptWords(withSectionGoal(withManuscriptGoal(book, 1000), 'Chapter One', 500)), manuscriptWords(book));
});
