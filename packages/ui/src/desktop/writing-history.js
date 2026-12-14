export function dayKey(ms) {
  const d = new Date(ms);
  return [d.getFullYear(), d.getMonth()+1, d.getDate()].join('-');
}

export function recordSession(rows, time, delta) {
  const last = rows.at(-1);
  if (last && time >= last.end && time - last.end < 15 * 60000 && dayKey(last.start) === dayKey(time)) {
    last.words += delta;
    last.end = time;
  } else rows.push({ start: time, end: time, words: delta });
}
