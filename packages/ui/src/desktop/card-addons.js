export const CARD_ADDONS_KEY = 'notebauer-card-addons';
export const TEMPLATE_EDITS_KEY = 'notebauer-card-template-edits';

const id = value => typeof value === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(value);
const label = value => typeof value === 'string' ? value.trim().slice(0, 80) : '';
const kinds = new Set(['quick', 'research', 'zettel']);

export function parseCardAddon(value) {
  if (value?.version !== 1 || !id(value.id) || !label(value.name) ||
      !Array.isArray(value.templates) || !value.templates.length || value.templates.length > 32) {
    throw new Error('Choose a version 1 Notebauer card add-on.');
  }
  const ids = new Set();
  const templates = value.templates.map(template => {
    if (!id(template?.id) || ids.has(template.id) || !label(template.name) || !kinds.has(template.kind)) {
      throw new Error('Each template needs a unique ID, a name, and a card type.');
    }
    const markdown = typeof template.markdown === 'string' ? template.markdown.replace(/\r\n?/g, '\n') : '';
    if (markdown.length > 32 * 1024 || !/^# [^\n]*\S[^\n]*(?:\n|$)/.test(markdown)) {
      throw new Error(`“${template.name}” must begin with a Markdown title and be at most 32 KB.`);
    }
    ids.add(template.id);
    return { id: template.id, name: label(template.name), kind: template.kind, markdown };
  });
  return { version: 1, id: value.id, name: label(value.name), templates };
}

export function readCardAddons(storage) {
  try {
    const stored = JSON.parse(storage?.getItem(CARD_ADDONS_KEY) ?? '[]');
    if (!Array.isArray(stored)) return [];
    const addons = new Map();
    for (const value of stored) {
      try { const addon = parseCardAddon(value); addons.set(addon.id, addon); }
      catch { /* A malformed add-on is omitted from the picker. */ }
    }
    return [...addons.values()];
  } catch { return []; }
}

export function addonTemplates(addons) {
  return addons.flatMap(addon => addon.templates.map(template => ({
    key: `addon:${addon.id}:${template.id}`, kind: template.kind, title: template.name, markdown: template.markdown,
  })));
}

export function replaceDraftBody(draft, body) {
  const end = draft.indexOf('\n---\n', 4);
  if (!draft.startsWith('---\n') || end < 0) throw new Error('The draft has no card metadata.');
  return draft.slice(0, end + 5) + body;
}

export function templateBody(markdown) {
  const body = markdown.replace(/\r\n?/g, '\n').trimStart();
  if (/^---[ \t]*(?:\n|$)/.test(body)) throw new Error('Enter the Markdown body without frontmatter.');
  if (!body) return '# ';
  return /^#(?:[ \t]|\n|$)/.test(body) ? body : '# \n\n' + body;
}

export function readTemplateEdits(storage) {
  try {
    const stored = JSON.parse(storage.getItem(TEMPLATE_EDITS_KEY) ?? '{}');
    return Object.fromEntries(Object.entries(stored).flatMap(([key, value]) => {
      try { return typeof value === 'string' ? [[key, templateBody(value)]] : []; }
      catch { return []; }
    }));
  } catch { return {}; }
}
