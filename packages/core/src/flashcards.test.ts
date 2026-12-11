import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  answer, compareTyped, deckCounts, emptyFlashcardData, flashcardStats, flashcardTemplate, formatWait, intervalFor, itemSides,
  newSchedule, normalizeFlashcardData, parseFlashcard, previewIntervals, renameFlashcard, retrievability, review, reviewItems,
  studyQueue, typedAnswer, type Rating,
} from './flashcards.ts';

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 10, 9, 0, 0).getTime();

test('a card with a back or clozes is a flashcard; its deck is deck: or its folder', () => {
  assert.equal(parseFlashcard('Zettel/Plain.md', '# Plain\n\nNo back.\n'), null);
  const basic = parseFlashcard('Latin/Verbs.md', '---\nuid: x\n---\n# Amo\n\n%% back %%\n\nI love\n')!;
  assert.deepEqual([basic.deck, basic.type, basic.front, basic.back, basic.title, basic.key], ['Latin', 'basic', '# Amo', 'I love', 'Amo', 'x']);
  assert.equal(reviewItems(basic)[0].id, 'x#forward', 'records follow the uid through renames');
  assert.equal(parseFlashcard('Top.md', 'Q\n%% back %%\nA')!.deck, 'Default');
  const named = parseFlashcard('Zettel/21.md', '---\ndeck: "Church History"\nflashcard: reverse\n---\nNicaea\n\n%%back%%\n\n325\n')!;
  assert.deepEqual([named.deck, named.type], ['Church History', 'reverse']);
  assert.deepEqual(reviewItems(named).map(item => item.id), ['Zettel/21.md#forward', 'Zettel/21.md#reverse']);
  const cloze = parseFlashcard('Creeds/Nicene.md', 'Nicaea met in {{c1::325}}; Chalcedon in {{c2::451::year}}. Again {{c1::325}}.\n')!;
  assert.deepEqual([cloze.type, cloze.clozes], ['cloze', [1, 2]]);
  assert.deepEqual(reviewItems(cloze).map(item => item.id), ['Creeds/Nicene.md#c1', 'Creeds/Nicene.md#c2']);
});

test('each item shows its own question and answer', () => {
  const cloze = parseFlashcard('C.md', 'Nicaea {{c1::325}}, Chalcedon {{c2::451::year}}.\n')!;
  const [one, two] = reviewItems(cloze);
  assert.deepEqual(itemSides(cloze, one), { question: 'Nicaea […], Chalcedon 451.', answer: 'Nicaea **325**, Chalcedon 451.' });
  assert.equal(itemSides(cloze, two).question, 'Nicaea 325, Chalcedon [year].');
  const reverse = parseFlashcard('R.md', '---\nflashcard: reverse\n---\nFront\n%% back %%\nBack\n')!;
  assert.deepEqual(itemSides(reverse, reviewItems(reverse)[1]), { question: 'Back', answer: 'Front' });
});

test('typed answers compare leniently', () => {
  const typed = parseFlashcard('T.md', '---\nflashcard: typed\n---\nCapital of France?\n%% back %%\n**Paris**\nmore\n')!;
  assert.equal(typed.type, 'typed');
  assert.equal(typedAnswer(typed), 'Paris');
  assert.equal(compareTyped(' paris. ', 'Paris'), 'exact');
  assert.equal(compareTyped('Pariss', 'Paris'), 'close');
  assert.equal(compareTyped('Rome', 'Paris'), 'wrong');
  assert.equal(compareTyped('', 'Paris'), 'wrong');
});

test('FSRS: recall at the stability interval is the desired retention', () => {
  assert.ok(Math.abs(retrievability(10, 10) - 0.9) < 1e-9);
  assert.equal(intervalFor(10), 10);
  assert.equal(intervalFor(0.2), 1);
});

test('FSRS: new cards learn in minutes, then graduate to days; Again sends a review back to relearning', () => {
  let s = newSchedule(NOW);
  const fresh = previewIntervals(s, NOW);
  assert.deepEqual([fresh[1], fresh[2], fresh[3]], ['1m', '6m', '10m']);
  assert.match(fresh[4], /^\d+d$/);
  s = review(s, 3, NOW);
  assert.equal(s.state, 'learning');
  assert.equal(s.due, NOW + 10 * 60_000);
  s = review(s, 3, NOW + 10 * 60_000);
  assert.equal(s.state, 'review');
  const firstInterval = Math.round((s.due - (NOW + 10 * 60_000)) / DAY);
  assert.ok(firstInterval >= 1 && firstInterval <= 5, `first interval ${firstInterval}`);
  // Reviewed on time and remembered: the interval grows.
  const reviewed = review(s, 3, s.due);
  assert.ok(reviewed.due - s.due > s.due - s.last!, 'interval grows');
  assert.ok(reviewed.stability > s.stability);
  // Forgotten: back to relearning, a lapse, stability falls.
  const lapsed = review(reviewed, 1, reviewed.due);
  assert.deepEqual([lapsed.state, lapsed.lapses], ['relearning', 1]);
  assert.ok(lapsed.stability < reviewed.stability);
  // Review buttons always order Hard < Good < Easy.
  const waits = [2, 3, 4].map(rating => review(reviewed, rating as Rating, reviewed.due).due);
  assert.ok(waits[0] < waits[1] && waits[1] < waits[2]);
  // Difficulty stays within 1–10 under any run of answers.
  let d = newSchedule(NOW), at = NOW;
  for (const rating of [1, 1, 1, 1, 4, 4, 4, 4, 2, 3] as Rating[]) { d = review(d, rating, at); at = d.due; assert.ok(d.difficulty >= 1 && d.difficulty <= 10); }
});

test('the queue: learning, then due reviews, then new cards up to the daily limit; sides spread apart', () => {
  const cards = ['A', 'B', 'C', 'D'].map(name => parseFlashcard(`Deck/${name}.md`, `---\nflashcard: reverse\n---\n${name}\n%% back %%\nx`)!);
  const items = cards.flatMap(reviewItems);
  let data = { ...emptyFlashcardData(), newPerDay: 3 };
  let queue = studyQueue(items, data, NOW);
  assert.equal(queue.length, 3);
  assert.notEqual(queue[0].path, queue[1].path);
  data = answer(data, queue[0].id, 3, NOW); // now learning, due in 10 minutes
  queue = studyQueue(items, data, NOW + 60_000);
  assert.equal(queue[0].id, items[0].id, 'learning comes first');
  assert.equal(queue.length, 3, 'one new card used today, two left, plus the learning one');
  assert.deepEqual(deckCounts(items, data, NOW)[0], { deck: 'Deck', total: 8, fresh: 7, learning: 1, due: 0 });
  assert.equal(studyQueue(items, data, NOW, 'Other').length, 0);
});

test('the review file: answers logged, renames followed, bad entries dropped', () => {
  let data = answer(emptyFlashcardData(), 'Deck/A.md#forward', 4, NOW);
  assert.equal(data.items['Deck/A.md#forward'].state, 'review');
  assert.equal(data.log.length, 1);
  data = renameFlashcard(data, 'Deck/A.md', 'Deck/Alpha.md');
  assert.deepEqual(Object.keys(data.items), ['Deck/Alpha.md#forward']);
  assert.equal(data.log[0].id, 'Deck/Alpha.md#forward');
  const read = normalizeFlashcardData(JSON.parse(JSON.stringify({ ...data, items: { ...data.items, bad: { state: 'x' } }, log: [...data.log, { id: 1 }] })));
  assert.deepEqual(Object.keys(read.items), ['Deck/Alpha.md#forward']);
  assert.equal(read.log.length, 1);
  assert.deepEqual(normalizeFlashcardData(null), emptyFlashcardData());
});

test('stats: today, streak, retention and the week ahead', () => {
  const items = reviewItems(parseFlashcard('D/A.md', 'Q\n%% back %%\nA')!).concat(reviewItems(parseFlashcard('D/B.md', 'Q\n%% back %%\nA')!));
  let data = answer(emptyFlashcardData(), items[0].id, 4, NOW - DAY); // yesterday
  data = answer(data, items[0].id, 3, NOW); // today, a review
  const stats = flashcardStats(items, data, NOW);
  assert.equal(stats.reviewedToday, 1);
  assert.equal(stats.streak, 2);
  assert.equal(stats.retention30, 1);
  assert.equal(stats.fresh, 1);
  assert.equal(stats.byDay.at(-1)!.count, 1);
  assert.equal(stats.forecast.reduce((a, b) => a + b, 0), 0, 'nothing due this week after a Good');
});

test('waits read like Anki; templates', () => {
  assert.deepEqual([formatWait(60_000), formatWait(3_600_000 * 5), formatWait(3 * DAY), formatWait(62 * DAY), formatWait(800 * DAY)], ['1m', '5h', '3d', '2mo', '2.2y']);
  assert.equal(flashcardTemplate('basic'), 'Question\n\n%% back %%\n\nAnswer\n');
  assert.match(flashcardTemplate('cloze'), /\{\{c1::answer\}\}/);
});

test('flashcards on disk: new cards in their deck folder, the review file guarded by its revision', async () => {
  const { mkdtemp, readFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const { nodeFileSystem } = await import('./node/node-fs.ts');
  const { Vault } = await import('./vault.ts');
  const { Drafts } = await import('./drafts.ts');
  const { createFlashcard, flashcardSnapshot, writeFlashcardData } = await import('./flashcard-cards.ts');
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-flash-'));
  try {
    const fs = await nodeFileSystem(root, async () => {});
    const drafts = new Drafts(new Vault(fs));
    const made = await createFlashcard(drafts, { deck: 'Latin/Verbs', type: 'reverse', front: 'amo', back: 'I love' });
    assert.equal(made.card.id, 'Latin/Verbs/amo.md');
    assert.match(made.text, /^---\n[\s\S]*flashcard: reverse\n---\namo\n\n%% back %%\n\nI love\n$/);
    await createFlashcard(drafts, { deck: 'Default', type: 'cloze', front: 'Nicaea met in {{c1::325}}.', back: '' });
    await assert.rejects(createFlashcard(drafts, { deck: 'X', type: 'cloze', front: 'No marks', back: '' }), /\{\{c1::this\}\}/);
    let snapshot = await flashcardSnapshot(drafts);
    assert.deepEqual(snapshot.cards.map(card => [card.path, card.deck, card.type]).sort(),
      [['Latin/Verbs/amo.md', 'Latin/Verbs', 'reverse'], ['Nicaea met in 325.md', 'Default', 'cloze']]);
    assert.ok(snapshot.folders.includes('Latin/Verbs'));
    assert.equal(snapshot.revision, null);
    const amo = snapshot.cards.find(card => card.deck === 'Latin/Verbs')!;
    const amoId = reviewItems(amo)[0].id;
    const data = answer(snapshot.data, amoId, 3, NOW);
    const revision = await writeFlashcardData(drafts, null, data);
    assert.equal(JSON.parse(await readFile(path.join(root, '.notebauer', 'flashcards.json'), 'utf8')).log.length, 1);
    await assert.rejects(writeFlashcardData(drafts, null, data));
    await writeFlashcardData(drafts, revision, answer(data, amoId, 3, NOW + 600_000));
    snapshot = await flashcardSnapshot(drafts);
    assert.equal(snapshot.data.items[amoId].state, 'review');
    assert.notEqual(amo.key, amo.path, 'new flashcards carry a uid');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('New Deck names are tidied, kept sorted and not duplicated; empty decks are listed', async () => {
  const { addDeck, cleanDeckName, deckCounts, emptyFlashcardData } = await import('./flashcards.ts');
  assert.equal(cleanDeckName('  Spanish //  Verbs  / '), 'Spanish/Verbs');
  let data = addDeck(emptyFlashcardData(), 'Spanish / Verbs');
  data = addDeck(data, 'spanish/verbs');
  data = addDeck(data, 'Greek');
  data = addDeck(data, '   ');
  assert.deepEqual(data.decks, ['Greek', 'Spanish/Verbs']);
  assert.deepEqual(deckCounts([], data, Date.now()).map(row => [row.deck, row.total]), [['Greek', 0], ['Spanish/Verbs', 0]]);
});

test('trained weights and desired retention are saved, validated and used for scheduling', async () => {
  const { answer, emptyFlashcardData, normalizeFlashcardData, paramsOf, FSRS_WEIGHTS, DESIRED_RETENTION } = await import('./flashcards.ts');
  const w = FSRS_WEIGHTS.map((x, i) => i === 2 ? 1.0 : x);
  const saved = normalizeFlashcardData(JSON.parse(JSON.stringify({ ...emptyFlashcardData(), retention: 0.85, decks: ['B', 'A'],
    trained: { w, trainedAt: 1, reviews: 500, logLoss: 0.3, logLossDefault: 0.35, rmse: 0.03, rmseDefault: 0.06 } })));
  assert.equal(saved.retention, 0.85);
  assert.deepEqual(saved.decks, ['A', 'B']);
  assert.deepEqual(paramsOf(saved).w, w);
  // Bad values fall back to the defaults.
  const bad = normalizeFlashcardData({ retention: 2, trained: { w: [1, 2], trainedAt: 1 } });
  assert.equal(bad.retention, DESIRED_RETENTION);
  assert.equal(bad.trained, null);
  // A Good answer on a new card uses the trained initial stability (1.0 instead of 3.17).
  const now = Date.UTC(2026, 0, 1);
  assert.equal(answer(saved, 'x#forward', 3, now).items['x#forward'].stability, 1.0);
  // Lower desired retention means longer waits.
  const review = { state: 'review' as const, due: now, stability: 10, difficulty: 5, reps: 3, lapses: 0, last: now - 10 * 86_400_000, step: 0 };
  const at = (retention: number) => answer({ ...saved, retention, items: { r: review } }, 'r', 3, now).items.r.due;
  assert.ok(at(0.8) > at(0.95));
});
