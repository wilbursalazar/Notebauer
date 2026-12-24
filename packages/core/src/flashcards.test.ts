import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  allowMoreToday, answer, drawnCovers, pictureParts, compareTyped, deckCounts, emptyFlashcardData, flashcardStats, flashcardTemplate, formatWait, intervalFor, itemSides, needsQuestion,
  newSchedule, normalizeFlashcardData, parseFlashcard, pauseCards, previewIntervals, renameFlashcards, retrievability, review, reviewItems,
  startOfTomorrow, startOver, studyQueue, typedAnswer, type Rating,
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
  assert.deepEqual(deckCounts(items, data, NOW)[0], { deck: 'Deck', cards: 4, total: 8, fresh: 7, learning: 1, due: 0 });
  assert.equal(studyQueue(items, data, NOW, 'Other').length, 0);
});

test('the review file: answers logged, renames followed, bad entries dropped', () => {
  let data = answer(emptyFlashcardData(), 'Deck/A.md#forward', 4, NOW);
  assert.equal(data.items['Deck/A.md#forward'].state, 'review');
  assert.equal(data.log.length, 1);
  data = renameFlashcards(data, [{ from: 'Deck/A.md', to: 'Deck/Alpha.md' }]);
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
  assert.equal(new Date(stats.byDay[0].at).getDay(), 0, 'weeks start on Sunday');
  assert.equal(Math.ceil(stats.byDay.length / 7), 53);
  assert.deepEqual([stats.studied, stats.longest], [2, 2]);
  assert.equal(flashcardStats([], data, NOW).streak, 2, 'days studied count after their cards are gone');
  assert.equal(stats.forecast.reduce((a, b) => a + b, 0), 0, 'nothing due this week after a Good');
});

test('the hardest cards: forgotten three times or more, worst first, a card once, set-aside ones left out', async () => {
  const { hardest } = await import('./flashcards.ts');
  const items = ['A', 'B', 'C', 'D'].flatMap(name => reviewItems(parseFlashcard(`D/${name}.md`, `---\nuid: ${name}\nflashcard: reverse\n---\nQ\n%% back %%\nA`)!));
  const data = emptyFlashcardData();
  const lapsed = (lapses: number) => ({ state: 'review' as const, due: NOW, stability: 1, difficulty: 9, reps: 9, lapses, last: NOW, step: 0 });
  const of = (name: string) => items.filter(item => item.path === `D/${name}.md`);
  data.items = { [of('A')[0].id]: lapsed(3), [of('B')[0].id]: lapsed(7), [of('B')[1].id]: lapsed(4), [of('C')[0].id]: lapsed(2), [of('D')[0].id]: lapsed(9) };
  data.paused = { [of('D')[0].id.split('#')[0]]: 0 };
  assert.deepEqual(hardest(items, data, NOW).map(item => item.path), ['D/B.md', 'D/A.md']);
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
  const { flashcardSnapshot, importFlashcards, writeFlashcardData } = await import('./flashcard-cards.ts');
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-flash-'));
  try {
    const fs = await nodeFileSystem(root, async () => {});
    const drafts = new Drafts(new Vault(fs));
    const card = { guid: '', tags: '', media: [], schedules: {} };
    const made = await importFlashcards(drafts, [{ ...card, deck: 'Latin/Verbs', type: 'reverse', front: 'amo', back: 'I love' },
      { ...card, deck: 'Default', type: 'cloze', front: 'Nicaea met in {{c1::325}}.', back: '' }], async () => null);
    assert.equal(made.created[0].id, 'Latin/Verbs/amo.md');
    assert.match(made.created[0].text, /^---\nuid: [\s\S]*flashcard: reverse\n---\namo\n\n%% back %%\n\nI love\n$/);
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

test('organising decks edits only the deck line: rename, nest, merge, and the folder default needs no line', async () => {
  const { withDeck, planDeckRename, deckRenameProblem, deckInside, deckTree, removeEmptyDeck, parseFlashcard, emptyFlashcardData } = await import('./flashcards.ts');
  // Setting a deck adds or replaces the line; the folder's own deck removes it.
  const plain = 'Q?\n\n%% back %%\n\nA\n';
  assert.equal(withDeck('Spanish/q.md', plain, 'Spanish'), plain);
  const tagged = withDeck('Spanish/q.md', plain, 'Languages/Spanish');
  assert.equal(tagged, '---\ndeck: Languages/Spanish\n---\nQ?\n\n%% back %%\n\nA\n');
  const fm = "---\ncard_id: '7'\ndeck: Old\n---\nQ?\n\n%% back %%\n\nA\n";
  assert.equal(withDeck('Spanish/q.md', fm, 'New Deck'), "---\ncard_id: '7'\ndeck: New Deck\n---\nQ?\n\n%% back %%\n\nA\n");
  assert.equal(withDeck('Spanish/q.md', fm, 'Spanish'), "---\ncard_id: '7'\n---\nQ?\n\n%% back %%\n\nA\n");
  assert.equal(withDeck('q.md', fm, 'Default'), "---\ncard_id: '7'\n---\nQ?\n\n%% back %%\n\nA\n");
  assert.equal(parseFlashcard('x/q.md', withDeck('x/q.md', plain, 'Math: Calculus'))!.deck, 'Math: Calculus');
  // Renaming carries subdecks and the empty decks list; other decks stay.
  const cards = [['Spanish/a.md', plain], ['Spanish/Verbs/b.md', plain], ['Math/c.md', plain]].map(([p, t]) => parseFlashcard(p, t)!);
  const data = { ...emptyFlashcardData(), decks: ['Spanish/Empty'] };
  const plan = planDeckRename(cards, data, 'Spanish', 'Languages/Spanish');
  assert.deepEqual(plan.moves, [{ path: 'Spanish/a.md', deck: 'Languages/Spanish' }, { path: 'Spanish/Verbs/b.md', deck: 'Languages/Spanish/Verbs' }]);
  assert.deepEqual(plan.data.decks, ['Languages/Spanish/Empty']);
  assert.equal(deckInside('Spanish/Verbs', 'Languages'), 'Languages/Verbs');
  assert.equal(deckInside('Languages/Verbs', null), 'Verbs');
  assert.equal(deckRenameProblem('Spanish', 'Spanish/Inner'), 'A deck can’t go inside itself.');
  assert.equal(deckRenameProblem('Spanish', ' / '), 'Give the deck a name.');
  assert.equal(deckRenameProblem('Spanish', 'Math'), null); // merging is allowed
  // The tree: parents appear and total their subdecks, children follow their parent.
  const tree = deckTree([{ deck: 'Spanish/Verbs', total: 2, fresh: 2, learning: 0, due: 0 }, { deck: 'Spanish', total: 1, fresh: 0, learning: 0, due: 1 },
    { deck: 'Spanish Lit', total: 1, fresh: 1, learning: 0, due: 0 }, { deck: 'Math/Calc/Limits', total: 1, fresh: 0, learning: 1, due: 0 }]);
  assert.deepEqual(tree.map(r => `${'  '.repeat(r.depth)}${r.name} ${r.total}`), ['Math 1', '  Calc 1', '    Limits 1', 'Spanish 3', '  Verbs 2', 'Spanish Lit 1']);
  assert.equal(tree.find(r => r.deck === 'Spanish')!.due, 1);
  assert.deepEqual(removeEmptyDeck({ ...emptyFlashcardData(), decks: ['A', 'A/B', 'AB'] }, 'A').decks, ['AB']);
});

test('moving flashcards to another deck rewrites only their deck line and keeps their review history', async () => {
  const { mkdtemp, readFile, rm, writeFile, mkdir } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const { nodeFileSystem } = await import('./node/node-fs.ts');
  const { Vault } = await import('./vault.ts');
  const { Drafts } = await import('./drafts.ts');
  const { flashcardSnapshot, moveFlashcards } = await import('./flashcard-cards.ts');
  const { planDeckRename } = await import('./flashcards.ts');
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-decks-'));
  try {
    await mkdir(path.join(root, 'Spanish', 'Verbs'), { recursive: true });
    await writeFile(path.join(root, 'Spanish', 'hola.md'), 'hola\n\n%% back %%\n\nhello\n');
    await writeFile(path.join(root, 'Spanish', 'Verbs', 'ser.md'), "---\ncard_id: '3'\n---\nser\n\n%% back %%\n\nto be\n");
    const fs = await nodeFileSystem(root, async () => {});
    const drafts = new Drafts(new Vault(fs));
    let snapshot = await flashcardSnapshot(drafts);
    const before = snapshot.cards.map(card => reviewItems(card)[0].id).sort();
    const plan = planDeckRename(snapshot.cards, snapshot.data, 'Spanish', 'Languages/Spanish');
    const result = await moveFlashcards(drafts, plan.moves);
    assert.equal(result.written.length, 2);
    assert.deepEqual(result.skipped, []);
    assert.equal(await readFile(path.join(root, 'Spanish', 'hola.md'), 'utf8'), '---\ndeck: Languages/Spanish\n---\nhola\n\n%% back %%\n\nhello\n');
    assert.equal(await readFile(path.join(root, 'Spanish', 'Verbs', 'ser.md'), 'utf8'), "---\ncard_id: '3'\ndeck: Languages/Spanish/Verbs\n---\nser\n\n%% back %%\n\nto be\n");
    snapshot = await flashcardSnapshot(drafts);
    assert.deepEqual(snapshot.cards.map(card => card.deck).sort(), ['Languages/Spanish', 'Languages/Spanish/Verbs']);
    assert.deepEqual(snapshot.cards.map(card => reviewItems(card)[0].id).sort(), before, 'same review ids: history kept');
    // Back to the folder's own deck: the line goes away again.
    await moveFlashcards(drafts, [{ path: 'Spanish/hola.md', deck: 'Spanish' }]);
    assert.equal(await readFile(path.join(root, 'Spanish', 'hola.md'), 'utf8'), 'hola\n\n%% back %%\n\nhello\n');
  } finally { await rm(root, { recursive: true, force: true }); }
});

async function scratchVault(t: { after(fn: () => Promise<void>): void }) {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const { nodeFileSystem } = await import('./node/node-fs.ts');
  const { Vault } = await import('./vault.ts');
  const { Drafts } = await import('./drafts.ts');
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-flash-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const fs = await nodeFileSystem(root, async () => {});
  return { fs, drafts: new Drafts(new Vault(fs)) };
}

test('imported cards land in their deck folders with pictures and progress; a second import finds nothing new', async t => {
  const { fs, drafts } = await scratchVault(t);
  const { planImport } = await import('./anki-import.ts');
  const { flashcardSnapshot, importFlashcards, knownCards } = await import('./flashcard-cards.ts');
  const due = NOW + 5 * DAY;
  const notes = [
    { guid: 'a"1', type: 'Basic', html: true, tags: 'rome', deck: 'History::Rome', fields: [{ name: 'Front', value: 'Which city?' }, { name: 'Back', value: '<img src="map (1).png"> [sound:hi.mp3]' }],
      schedules: { 0: { state: 'review' as const, due, stability: 9, difficulty: 5, reps: 3, lapses: 0, last: NOW, step: 0 } } },
    { guid: 'b', type: 'Cloze', html: true, tags: '', deck: 'History', fields: [{ name: 'Text', value: 'In {{c1::325}}' }, { name: 'Extra', value: 'More' }] },
  ];
  const files = new Map([['map (1).png', new Uint8Array([1, 2])], ['hi.mp3', new Uint8Array([3])]]);
  const run = async () => {
    const plan = planImport(notes, knownCards((await flashcardSnapshot(drafts)).cards), { deck: 'X', media: [...files.keys()] });
    return { plan, result: await importFlashcards(drafts, plan.cards, async name => files.get(name) ?? null) };
  };
  const first = await run();
  assert.equal(first.result.error, null);
  assert.equal(first.result.created.length, 2);
  const { cards, data } = await flashcardSnapshot(drafts);
  const city = cards.find(card => card.deck === 'History/Rome')!, creed = cards.find(card => card.deck === 'History')!;
  assert.match(city.back, /!\[map \(1\)\]\(\.\.\/\.\.\/Attachments\/map%20%281%29\.png\)/);
  assert.match(city.back, /\[▶ hi\.mp3\]\(\.\.\/\.\.\/Attachments\/hi\.mp3\)/);
  assert.ok(await fs.stat('Attachments/map (1).png'));
  assert.equal(data.items[`${city.key}#forward`].due, due);
  assert.deepEqual([creed.type, creed.front, creed.back, creed.named], ['cloze', 'In {{c1::325}}', 'More', false]);
  const again = await run();
  assert.deepEqual([again.plan.cards.length, again.plan.duplicates], [0, 2]);
});

test('renaming or moving a card without a uid keeps its history', async t => {
  const { fs, drafts } = await scratchVault(t);
  const { flashcardSnapshot, writeFlashcardData } = await import('./flashcard-cards.ts');
  const { Relocator } = await import('./relocate.ts');
  await fs.mkdir('Latin');
  await fs.writeText('Latin/amo.md', 'amo\n\n%% back %%\n\nI love\n');
  await writeFlashcardData(drafts, null, answer(emptyFlashcardData(), 'Latin/amo.md#forward', 3, NOW));
  await new Relocator(drafts.vault).relocate({ kind: 'renameFolder', path: 'Latin', name: 'Greek' });
  const { cards, data } = await flashcardSnapshot(drafts);
  assert.equal(cards[0].deck, 'Greek');
  assert.deepEqual([Object.keys(data.items), data.log[0].id], [['Greek/amo.md#forward'], 'Greek/amo.md#forward']);
});

test('deck folders are made whole and only empty ones go to the Trash; new counts respect the day’s limit', async t => {
  const { fs } = await scratchVault(t);
  const { makeDeckFolder } = await import('./flashcard-cards.ts');
  const { deckTree, newLeftToday } = await import('./flashcards.ts');
  await makeDeckFolder(fs, 'A/B/C');
  await makeDeckFolder(fs, 'A/B/C');
  assert.equal((await fs.stat('A/B/C'))?.kind, 'directory');
  const items = Array.from({ length: 58 }, (_, i) => ({ id: `c${i}#forward`, path: `D/${i}.md`, deck: 'D', kind: 'forward' as const }));
  let data = emptyFlashcardData();
  const row = () => deckTree(deckCounts(items as never, data, NOW), newLeftToday(data, NOW))[0];
  assert.deepEqual([row().cards, row().fresh], [58, 20]);
  for (let i = 0; i < 20; i++) data = answer(data, `c${i}#forward`, 4, NOW);
  assert.equal(row().fresh, 0, 'nothing new is promised once today’s are done');
});

test('a flashcard made from a note is its own file, linked back, and the note is left alone', async t => {
  const { fs, drafts } = await scratchVault(t);
  const { createFlashcard, undoFlashcard } = await import('./flashcard-cards.ts');
  const { SearchIndex } = await import('./search.ts');
  await fs.mkdir('Zettel');
  const note = '---\ncard_id: "1/2"\n---\n# Health | optimism\n\nNicaea met in 325.[^1] ![map](../Attachments/map.png)\n\n[^1]: Eusebius\n';
  await fs.writeText('Zettel/1-2-Health.md', note);
  const source = { card: 'Zettel/1-2-Health.md', title: 'Health | optimism' };
  const cloze = await createFlashcard(drafts, { type: 'cloze', deck: 'Church/Councils', front: 'Nicaea met in {{c1::325}}.[^1] ![map](../Attachments/map.png)', back: '', source });
  assert.equal(cloze.card.id.startsWith('Church/Councils/'), true);
  assert.equal(cloze.card.flashcard, true);
  assert.match(cloze.text, /\[\[\/Zettel\/1-2-Health\|Health optimism\]\]/);
  assert.match(cloze.text, /\]\(\.\.\/\.\.\/Attachments\/map\.png\)/);
  assert.equal(await fs.readText('Zettel/1-2-Health.md'), note);
  const parsed = parseFlashcard(cloze.card.id, cloze.text)!;
  assert.equal(parsed.type, 'cloze');
  assert.equal(parsed.back, '', 'the back stays empty');
  assert.equal(parsed.front.includes('%%'), false);
  assert.equal(parsed.source, '[[/Zettel/1-2-Health|Health optimism]]');
  const extra = await createFlashcard(drafts, { type: 'cloze', deck: 'Church', front: '{{c1::Constantine}} called it.', back: 'In spring.', source });
  const withExtra = parseFlashcard(extra.card.id, extra.text)!;
  assert.equal(withExtra.type, 'cloze');
  assert.equal(itemSides(withExtra, reviewItems(withExtra)[0]).answer, '**Constantine** called it.\n\nIn spring.');
  // It counts as a backlink, but doesn't file the note.
  const index = new SearchIndex();
  for (const id of ['Zettel/1-2-Health.md', cloze.card.id]) { const text = await fs.readText(id); index.update(await drafts.vault.describeFile(id, text), text); }
  assert.deepEqual(index.linksFor('Zettel/1-2-Health.md').incoming.map(([id]) => id), [cloze.card.id]);
  assert.deepEqual(index.connectedIds(), []);
  await fs.writeText(extra.card.id, extra.text + 'more', { expected: extra.text });
  assert.equal(await undoFlashcard(drafts, extra.card.id, extra.text), false, 'a changed flashcard stays');
  await assert.rejects(createFlashcard(drafts, { type: 'cloze', deck: 'Church', front: 'No blank', back: '' }), /Hide at least one word/);
  await assert.rejects(createFlashcard(drafts, { type: 'basic', deck: 'Manuscripts/Book', front: 'Q', back: 'A' }), /writing folder/);
});

test('a flashcard saved without a question waits instead of being asked', async t => {
  const { drafts } = await scratchVault(t);
  const { createFlashcard } = await import('./flashcard-cards.ts');
  const made = await createFlashcard(drafts, { type: 'basic', deck: '', front: ' ', back: 'AD 325', source: { href: '/Books/Church%20History.pdf#page=143', label: 'Church History, p. 143' } });
  assert.equal(made.card.id, 'Flashcards/AD 325.md');
  const card = parseFlashcard(made.card.id, made.text)!;
  assert.equal(needsQuestion(card), true);
  assert.deepEqual(reviewItems(card), []);
  assert.equal(card.source, '[Church History, p. 143](/Books/Church%20History.pdf#page=143)');
  const asked = parseFlashcard(made.card.id, made.text.replace('\n\n%% back', '\nWhen was Nicaea?\n\n%% back'))!;
  assert.equal(needsQuestion(asked), false);
  assert.equal(reviewItems(asked).length, 1);
  assert.equal(asked.back, 'AD 325');
});

test('a card without a question is named after its answer, never after the back marker', () => {
  assert.equal(parseFlashcard('F/a.md', '%% back %%\n\nConstantine called it.\n')?.title, 'Constantine called it.');
});

test('cards set aside are not asked until their time, or until they are brought back', () => {
  const items = ['a', 'b'].flatMap(name => reviewItems(parseFlashcard(`D/${name}.md`, `${name}\n%% back %%\nx`)!));
  let data = pauseCards(emptyFlashcardData(), ['D/a.md'], 0);
  assert.deepEqual(studyQueue(items, data, NOW).map(item => item.path), ['D/b.md']);
  assert.deepEqual([deckCounts(items, data, NOW)[0].cards, deckCounts(items, data, NOW)[0].fresh], [2, 1]);
  data = normalizeFlashcardData(JSON.parse(JSON.stringify(pauseCards(data, ['D/b.md'], startOfTomorrow(NOW)))));
  assert.equal(studyQueue(items, data, NOW).length, 0);
  assert.equal(studyQueue(items, data, NOW + DAY).length, 1, 'skipped until tomorrow');
  data = renameFlashcards(data, [{ from: 'D/a.md', to: 'E/a.md' }]);
  assert.equal(data.paused['E/a.md'], 0, 'follows a move');
  assert.equal(studyQueue(items, pauseCards(data, ['D/b.md'], null), NOW).length, 2);
});

test('more new cards today, and starting over', () => {
  const items = Array.from({ length: 30 }, (_, i) => reviewItems(parseFlashcard(`D/${i}.md`, 'q\n%% back %%\nx')!)[0]);
  let data = allowMoreToday(emptyFlashcardData(), 5, NOW);
  assert.equal(studyQueue(items, data, NOW).length, 25);
  assert.equal(studyQueue(items, data, NOW + DAY).length, 20, 'only for that day');
  data = answer(data, 'D/0.md#forward', 4, NOW);
  data = startOver(data, ['D/0.md']);
  assert.deepEqual([data.items['D/0.md#forward'], data.log.length], [undefined, 1]);
});

test('a streak survives the days the clocks change', () => {
  const items = reviewItems(parseFlashcard('a.md', 'q\n%% back %%\nx')!);
  for (const [year, month, day] of [[2026, 10, 3], [2026, 2, 10]]) {
    const now = new Date(year, month, day, 9).getTime();
    const log = Array.from({ length: 6 }, (_, i) => ({ id: items[0].id, at: new Date(year, month, day - i, 9).getTime(), rating: 3 as Rating, state: 'review' as const, interval: 1 }));
    assert.equal(flashcardStats(items, { ...emptyFlashcardData(), log }, now).streak, 6);
  }
});

test('a damaged review file is kept beside the new one; a missing question is written in; notes are never trashed', async t => {
  const { fs, drafts } = await scratchVault(t);
  const { createFlashcard, flashcardSnapshot, trashFlashcards, writeFlashcardData, writeQuestion } = await import('./flashcard-cards.ts');
  const made = await createFlashcard(drafts, { type: 'reverse', deck: 'D', front: '', back: 'AD 325' });
  await fs.writeText('D/Note.md', "---\ncard_id: '21'\n---\n# Note\n\nIn {{c1::325}}.\n", { createOnly: true });
  await fs.mkdir('.notebauer');
  await fs.writeText('.notebauer/flashcards.json', '{"version":1,"log":[{"id"', { createOnly: true });
  const { revision, data } = await flashcardSnapshot(drafts);
  await writeFlashcardData(drafts, revision, data);
  assert.equal(await fs.readText('.notebauer/flashcards (damaged).json'), '{"version":1,"log":[{"id"');
  await writeQuestion(drafts, made.card.id, ' When was Nicaea? ');
  const card = (await flashcardSnapshot(drafts)).cards.find(item => item.path === made.card.id)!;
  assert.deepEqual([card.front, card.back, card.type], ['When was Nicaea?', 'AD 325', 'reverse']);
  await assert.rejects(writeQuestion(drafts, made.card.id, 'Again?'), /already/);
  assert.deepEqual(await trashFlashcards(drafts, [made.card.id, 'D/Note.md']), { trashed: [made.card.id], staying: 1 });
});

test('a picture card asks for each cover, keeps the others shut, and survives being edited', async t => {
  const { fs, drafts } = await scratchVault(t);
  const { createFlashcard, editPicture, flashcardSnapshot, placePicture } = await import('./flashcard-cards.ts');
  const bytes = new Uint8Array([137, 80, 78, 71]);
  const placed = await placePicture(fs, { name: 'Sees (map).png', bytes });
  assert.deepEqual([placed, await placePicture(fs, { name: 'Sees (map).png', bytes })], [{ path: 'Attachments/Sees (map).png', fresh: true }, { path: 'Attachments/Sees (map).png', fresh: false }]);
  await assert.rejects(placePicture(fs, { name: 'a.exe', bytes }), /can’t show/);
  const cover = (n: number, label: string, more = {}) => ({ n, x: 10 * n, y: 12.345, w: 8, h: 5, oval: false, open: false, label, ...more });
  await assert.rejects(createFlashcard(drafts, { type: 'picture', deck: 'D/E', front: '', back: '', picture: placed.path, covers: [] }), /Drag over/);
  const made = await createFlashcard(drafts, { type: 'picture', deck: 'D/E', front: '', back: 'Five sees', picture: placed.path,
    covers: [cover(1, 'Antioch %% x'), cover(2, 'Rome', { oval: true }), cover(3, '', { open: true })], source: { href: '/a.pdf#page=3', label: 'Atlas, p. 3' } });
  assert.match(made.text, /!\[Sees \(map\)\]\(\.\.\/\.\.\/Attachments\/Sees%20%28map%29\.png\)/);
  const card = (await flashcardSnapshot(drafts)).cards[0];
  assert.deepEqual([card.type, card.covers.length, card.covers[0].label, card.covers[1].oval, card.back, needsQuestion(card)], ['picture', 3, 'Antioch % x', true, 'Five sees', false]);
  assert.ok(!card.front.includes('%%'));
  assert.ok(pictureParts(card).location.startsWith('../../Attachments/'));
  assert.equal((await placePicture(fs, { card: card.path, location: pictureParts(card).location })).path, placed.path);
  const items = reviewItems(card);
  assert.deepEqual(items.map(item => item.id.split('#')[1]), ['c1', 'c2', 'c3']);
  assert.deepEqual(drawnCovers(card, items[1], false).map(item => item.kind), ['shut', 'ask'], 'an open cover shows while another is asked');
  assert.deepEqual(drawnCovers(card, items[1], true).map(item => item.kind), ['shut', 'found']);
  assert.equal(itemSides(card, items[1]).answer, '**Rome**\n\nFive sees');
  await editPicture(drafts, card.path, { front: 'Which see?', covers: card.covers.slice(1), back: '' });
  const after = (await flashcardSnapshot(drafts)).cards[0];
  assert.deepEqual([after.key, pictureParts(after).question, after.back, reviewItems(after).map(item => item.cloze), after.source], [card.key, 'Which see?', '', [2, 3], '[Atlas, p. 3](/a.pdf#page=3)']);
  assert.equal(parseFlashcard('x.md', '%% cover 1: 1 1 5 5 %%\n\nNo picture'), null);
});
