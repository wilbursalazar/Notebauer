// Trains FSRS on your own review history (Anki's "Optimize"): the 19 weights are fitted so the
// predicted chance of remembering matches what actually happened, by minimizing log loss with Adam.
// Honest by construction: the fit is checked on the most recent fifth of reviews it never saw, and
// it is only adopted when it predicts those better than the defaults.
import {
  DEFAULT_PARAMS, FSRS_WEIGHTS, forgetStability, initialDifficulty, initialStability, nextDifficulty, recallStability,
  retrievability, shortTermStability, type Rating, type ReviewLog,
} from './flashcards.ts';

const DAY = 86_400_000;
/** FSRS-rs's bounds for each weight. */
export const WEIGHT_BOUNDS: [number, number][] = [
  [0.001, 100], [0.001, 100], [0.001, 100], [0.001, 100], [1, 10], [0.001, 4], [0.001, 4], [0.001, 0.75], [0, 4.5], [0, 0.8],
  [0.001, 3.5], [0.001, 5], [0.001, 0.25], [0.001, 0.9], [0, 4], [0, 1], [1, 6], [0, 2], [0, 2],
];
/** Fewer long-term reviews than this and the defaults are better than any fit. */
export const MIN_REVIEWS = 64;

export interface Sample { history: { at: number; rating: Rating }[]; } // one item's reviews, oldest first
export interface FitReport {
  adopted: boolean; weights: number[]; reviews: number; reason: string;
  logLoss: number; logLossDefault: number; rmse: number; rmseDefault: number;
  calibration: { predicted: number; actual: number; count: number }[];
}

/** Each item's reviews in order, from the log. */
export function histories(log: ReviewLog[]): Sample[] {
  const byId = new Map<string, { at: number; rating: Rating }[]>();
  for (const entry of log) {
    const list = byId.get(entry.id) ?? [];
    list.push({ at: entry.at, rating: entry.rating });
    byId.set(entry.id, list);
  }
  return [...byId.values()].map(history => ({ history: history.sort((a, b) => a.at - b.at) }));
}

/** Every long-term review (a day or more after the last one) with the recall the weights predicted for it. */
export function predictions(samples: Sample[], w: number[], from = -Infinity, until = Infinity): { p: number; y: number; at: number }[] {
  const out: { p: number; y: number; at: number }[] = [];
  for (const { history } of samples) {
    let s = 0, d = 0, last = 0;
    history.forEach(({ at, rating }, index) => {
      if (index === 0) { s = initialStability(w, rating); d = initialDifficulty(w, rating); last = at; return; }
      const elapsed = (at - last) / DAY;
      if (elapsed >= 1) {
        const r = retrievability(elapsed, s);
        if (at >= from && at < until) out.push({ p: Math.min(1 - 1e-6, Math.max(1e-6, r)), y: rating > 1 ? 1 : 0, at });
        s = rating === 1 ? forgetStability(w, d, s, r) : recallStability(w, d, s, r, rating);
      } else s = shortTermStability(w, s, rating);
      s = Math.min(Math.max(s, 0.01), 36_500);
      d = nextDifficulty(w, d, rating);
      last = at;
    });
  }
  return out;
}

const logLoss = (rows: { p: number; y: number }[]) => rows.length ? -rows.reduce((sum, { p, y }) => sum + (y ? Math.log(p) : Math.log(1 - p)), 0) / rows.length : 0;

/** FSRS's RMSE (bins): predictions grouped by predicted recall, the gap to what happened in each, weighted by size. */
export function rmseBins(rows: { p: number; y: number }[], bins = 20) {
  const groups = Array.from({ length: bins }, () => ({ p: 0, y: 0, n: 0 }));
  for (const row of rows) { const g = groups[Math.min(bins - 1, Math.floor(row.p * bins))]; g.p += row.p; g.y += row.y; g.n++; }
  const used = groups.filter(g => g.n);
  const n = rows.length || 1;
  const rmse = Math.sqrt(used.reduce((sum, g) => sum + g.n * ((g.p - g.y) / g.n) ** 2, 0) / n);
  return { rmse, calibration: used.map(g => ({ predicted: g.p / g.n, actual: g.y / g.n, count: g.n })) };
}

const clampWeights = (w: number[]) => w.map((value, i) => Math.min(WEIGHT_BOUNDS[i][1], Math.max(WEIGHT_BOUNDS[i][0], value)));

/** Fits weights to the reviews before `until`, starting from `start`. Pure and deterministic. */
export function fitWeights(samples: Sample[], start: number[] = FSRS_WEIGHTS, until = Infinity, iterations = 160): number[] {
  const count = predictions(samples, start, -Infinity, until).length;
  if (!count) return [...start];
  // A gentle pull toward the defaults, weaker the more reviews there are, keeps small histories sane.
  const pull = 4 / count;
  const scale = WEIGHT_BOUNDS.map(([low, high]) => Math.max(0.05, (Math.min(high, 10) - low) / 10));
  const objective = (w: number[]) => logLoss(predictions(samples, w, -Infinity, until))
    + pull * w.reduce((sum, value, i) => sum + ((value - FSRS_WEIGHTS[i]) / scale[i]) ** 2, 0);
  let w = clampWeights([...start]);
  const m = new Array(w.length).fill(0), v = new Array(w.length).fill(0);
  const rate = 0.04, beta1 = 0.9, beta2 = 0.999;
  let best = w, bestLoss = objective(w);
  for (let step = 1; step <= iterations; step++) {
    const gradient = w.map((value, i) => {
      const h = scale[i] * 1e-3;
      const up = [...w], down = [...w];
      up[i] = value + h; down[i] = value - h;
      return (objective(clampWeights(up)) - objective(clampWeights(down))) / (2 * h);
    });
    w = clampWeights(w.map((value, i) => {
      m[i] = beta1 * m[i] + (1 - beta1) * gradient[i];
      v[i] = beta2 * v[i] + (1 - beta2) * gradient[i] ** 2;
      const mHat = m[i] / (1 - beta1 ** step), vHat = v[i] / (1 - beta2 ** step);
      return value - rate * scale[i] * mHat / (Math.sqrt(vHat) + 1e-8);
    }));
    const loss = objective(w);
    if (loss < bestLoss - 1e-9) { best = w; bestLoss = loss; }
  }
  return best;
}

/** Optimizes on everything, after checking on held-out recent reviews that a fit helps at all. */
export function optimize(log: ReviewLog[], current: number[] | null = null): FitReport {
  const samples = histories(log);
  const all = predictions(samples, FSRS_WEIGHTS);
  const empty = { logLoss: 0, logLossDefault: 0, rmse: 0, rmseDefault: 0, calibration: [] };
  if (all.length < MIN_REVIEWS) {
    return { adopted: false, weights: current ?? [...FSRS_WEIGHTS], reviews: all.length, ...empty,
      reason: `Needs ${MIN_REVIEWS - all.length} more reviews a day or more apart before it can learn your memory.` };
  }
  // Hold out the most recent fifth of reviews by time.
  const times = all.map(row => row.at).sort((a, b) => a - b);
  const cut = times[Math.floor(times.length * 0.8)];
  const trial = fitWeights(samples, FSRS_WEIGHTS, cut);
  const heldTrial = predictions(samples, trial, cut), heldDefault = predictions(samples, FSRS_WEIGHTS, cut);
  const helps = logLoss(heldTrial) < logLoss(heldDefault);
  const weights = helps ? fitWeights(samples, trial) : [...FSRS_WEIGHTS];
  const fitted = predictions(samples, weights);
  const binsFit = rmseBins(fitted), binsDefault = rmseBins(all);
  return {
    adopted: helps, weights, reviews: all.length,
    logLoss: logLoss(fitted), logLossDefault: logLoss(all), rmse: binsFit.rmse, rmseDefault: binsDefault.rmse, calibration: binsFit.calibration,
    reason: helps ? 'Fitted to your reviews; it predicted your most recent reviews better than the defaults.'
      : 'Your reviews are still predicted best by the defaults, so they stay.',
  };
}

export { DEFAULT_PARAMS };

/** Trains on a vault's review log; the returned data keeps the new weights only when they were adopted. */
export function trainFlashcards<T extends { log: ReviewLog[]; trained: unknown }>(data: T, now: number): { data: T; report: FitReport } {
  const report = optimize(data.log);
  if (!report.adopted) return { data: { ...data, trained: null }, report };
  return { data: { ...data, trained: { w: report.weights, trainedAt: now, reviews: report.reviews, logLoss: report.logLoss,
    logLossDefault: report.logLossDefault, rmse: report.rmse, rmseDefault: report.rmseDefault } }, report };
}
