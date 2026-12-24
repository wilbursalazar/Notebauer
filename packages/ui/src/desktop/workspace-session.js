export function restoreWorkspace(raw, cards, folders) {
  let state;
  try { state = JSON.parse(raw); } catch { /* Discard incomplete preferences. */ }
  const byId = new Map(cards.map(card => [card.id, card]));
  const ids = Array.isArray(state?.tabs) ? [...new Set(state.tabs)] : [];
  return {
    tabs: ids.map(id => byId.get(id)).filter(Boolean),
    folder: folders.includes(state?.folder) ? state.folder : null,
    reader: typeof state?.reader === 'string' ? state.reader : null,
    expanded: state?.expanded === true,
    place: ['cards', 'exposition', 'flashcards'].includes(state?.place) ? state.place : null,
  };
}

/** What to open for the place the app was left in: the last card, unless that would land in the other place. */
export function entryAt(place, cards, lastCard, lastManuscript) {
  const find = id => id && cards.find(card => card.id === id) || null;
  const last = find(lastCard);
  if (place === 'exposition' && !last?.manuscript) return find(lastManuscript) ?? last;
  return place === 'cards' && last?.manuscript ? null : last;
}
