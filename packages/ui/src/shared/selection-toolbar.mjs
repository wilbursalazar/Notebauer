export const SELECTION_TOOLBAR_KEY = 'notebauer-selection-toolbar';

// The first groups follow the order and defaults of the Swift selection toolbar.
const entries = [
  ['Bold', 'B', true], ['Italic', 'I', true], ['Underline', 'U'], ['Strikethrough', 'S'],
  ['Highlight', 'mark', true], ['Superscript', 'x²'], ['Subscript', 'x₂'], ['Small Caps', 'Sᴄ'], ['Inline Code', '‹/›', true],
  ['Heading 1', 'H1', true], ['Heading 2', 'H2', true], ['Heading 3', 'H3', true],
  ['Bulleted list', 'bullet', true], ['Numbered list', 'numbered'], ['Checkbox list', 'task'], ['Block quote', 'quote'], ['Code block', '{}'],
  ['Wiki Link', 'link', true], ['Web link', 'web'], ['Footnote', '[¹]'], ['Zotero source', 'zotero', true],
  ['Inline Math', '$', true], ['Display Math', '$$'],
  ['Card', 'cards', true], ['Flashcard', 'flashcards', true], ['Cloze', '[…]', true],
  ['Paragraph', '¶'], ['Heading 4', 'H4'], ['Heading 5', 'H5'], ['Heading 6', 'H6'],
  ['Make Research Card from Selection', 'R+', true], ['Make Quick Card from Selection', 'Q+', true],
  ['Make Zettel from Selection', 'Z+', true], ['Copy selected Markdown', 'copy', true],
];
export const selectionToolbarItems = new Map(entries.map(([title, face, visible]) => [title, { face, visible: Boolean(visible) }]));

export function readSelectionToolbar(storage) {
  const ordered = new Map();
  try {
    const stored = JSON.parse(storage.getItem(SELECTION_TOOLBAR_KEY) ?? '[]');
    for (const item of Array.isArray(stored) ? stored : []) {
      if (selectionToolbarItems.has(item?.title) && !ordered.has(item.title) && typeof item.visible === 'boolean') {
        ordered.set(item.title, { title: item.title, visible: item.visible });
      }
    }
  } catch { /* Use the built-in layout when preferences are damaged. */ }
  const items = [...ordered.values()], titles = [...selectionToolbarItems.keys()];
  // A button that is new since the layout was saved goes where it belongs, beside the one it normally precedes.
  for (const title of ordered.size ? titles.slice().reverse() : titles) {
    if (ordered.has(title)) continue;
    const next = items.findIndex(item => item.title === titles[titles.indexOf(title) + 1]);
    items.splice(ordered.size && next >= 0 ? next : items.length, 0, { title, visible: selectionToolbarItems.get(title).visible });
  }
  return items;
}
