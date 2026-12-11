import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FSRS_WEIGHTS, retrievability, initialStability, initialDifficulty, recallStability, forgetStability, nextDifficulty,
  intervalFor, type Rating, type ReviewLog } from './flashcards.ts';
import { histories, MIN_REVIEWS, optimize, predictions, rmseBins } from './fsrs-optimizer.ts';

const DAY = 86_400_000;
// A seeded random generator, so the simulated learner is the same every run.
function rng(seed: number) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }; }

/** A learner whose memory follows `truth`, reviewed when FSRS (with the defaults) says, for `cards` cards. */
function simulate(truth: number[], cards: number, seed = 7): ReviewLog[] {
  const random = rng(seed), log: ReviewLog[] = [];
  for (let c = 0; c < cards; c++) {
    let at = c * 3600_000, s = 0, d = 0;
    const id = `card${c}#forward`;
    const first = (random() < 0.3 ? 1 : 3) as Rating;
    s = initialStability(truth, first); d = initialDifficulty(truth, first);
    log.push({ id, at, rating: first, state: 'new', interval: 0 });
    let scheduled = initialStability(FSRS_WEIGHTS, first);
    for (let n = 0; n < 8; n++) {
      // Real reviews drift around the due date.
      const wait = Math.max(1, Math.round(intervalFor(scheduled) * (0.6 + random() * 0.9)));
      at += wait * DAY;
      const r = retrievability(wait, s);
      const remembered = random() < r;
      const rating = (remembered ? (random() < 0.15 ? 2 : random() < 0.1 ? 4 : 3) : 1) as Rating;
      log.push({ id, at, rating, state: 'review', interval: wait });
      s = remembered ? recallStability(truth, d, s, r, rating) : forgetStability(truth, d, s, r);
      d = nextDifficulty(truth, d, rating);
      scheduled = Math.max(0.5, s * (remembered ? 1 : 0.5));
    }
  }
  return log;
}

test('too few reviews keeps the defaults and says how many more it needs', () => {
  const report = optimize(simulate(FSRS_WEIGHTS, 3));
  assert.equal(report.adopted, false);
  assert.deepEqual(report.weights, FSRS_WEIGHTS);
  assert.match(report.reason, /more reviews/);
  assert.ok(report.reviews < MIN_REVIEWS);
});

test('histories groups each item and sorts its reviews by time', () => {
  const h = histories([
    { id: 'a', at: 5, rating: 3, state: 'review', interval: 1 },
    { id: 'b', at: 1, rating: 3, state: 'new', interval: 0 },
    { id: 'a', at: 2, rating: 1, state: 'new', interval: 0 },
  ]);
  assert.equal(h.length, 2);
  assert.deepEqual(h[0].history.map(x => x.at), [2, 5]);
});

test('rmseBins is zero for a perfectly calibrated predictor', () => {
  const rows = [...Array(10)].map((_, i) => ({ p: 0.5, y: i % 2 }));
  assert.equal(rmseBins(rows).rmse, 0);
});

test('a learner who forgets faster than average gets weights that predict them better', () => {
  // This learner's memory is weaker: lower initial stability and slower growth.
  const truth = [...FSRS_WEIGHTS];
  truth[0] = 0.15; truth[1] = 0.4; truth[2] = 1.2; truth[3] = 5; truth[8] = 1.0; truth[10] = 0.7;
  const log = simulate(truth, 260);
  const started = Date.now();
  const report = optimize(log);
  const seconds = (Date.now() - started) / 1000;
  assert.equal(report.adopted, true, report.reason);
  assert.ok(report.logLoss < report.logLossDefault, `${report.logLoss} vs ${report.logLossDefault}`);
  assert.ok(report.rmse < report.rmseDefault * 0.8, `rmse ${report.rmse} vs ${report.rmseDefault}`);
  // It moved toward the truth: initial stability for Good fell from 3.17.
  assert.ok(report.weights[2] < FSRS_WEIGHTS[2], `w2 ${report.weights[2]}`);
  assert.ok(seconds < 20, `took ${seconds}s`);
  // Fitted predictions on the whole history are better calibrated.
  const s = histories(log);
  assert.ok(rmseBins(predictions(s, report.weights)).rmse < rmseBins(predictions(s, FSRS_WEIGHTS)).rmse);
});

test('a learner who matches the defaults keeps them or barely changes them', () => {
  const report = optimize(simulate(FSRS_WEIGHTS, 200, 11));
  if (report.adopted) assert.ok(report.logLoss <= report.logLossDefault + 1e-9);
  else assert.deepEqual(report.weights, FSRS_WEIGHTS);
});
