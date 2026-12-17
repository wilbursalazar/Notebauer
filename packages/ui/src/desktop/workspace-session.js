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
  };
}
