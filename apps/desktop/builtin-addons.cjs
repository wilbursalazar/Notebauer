// Manifests of the add-ons built into the app (packages/ui/src/shared/builtin). Requests from these IDs are
// checked against these manifests, not against a folder in the vault; builtin-addons.test.cjs keeps them equal.
const BUILTIN_MANIFESTS = Object.freeze({
  'flashcards-anki': Object.freeze({
    id: 'flashcards-anki', name: 'Flashcards', version: '1.4.0', apiVersion: 2,
    description: 'Flashcards’ Anki tools: export to Anki CSV and check decks for duplicates and unfinished cards.',
    permissions: Object.freeze({ files: Object.freeze(['saveCsv']) }),
  }),
});

module.exports = { BUILTIN_MANIFESTS };
