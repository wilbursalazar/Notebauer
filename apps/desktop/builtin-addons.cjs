// Manifests of the add-ons built into the app (packages/ui/src/shared/builtin). Requests from these IDs are
// checked against these manifests, not against a folder in the vault; builtin-addons.test.cjs keeps them equal.
const BUILTIN_MANIFESTS = Object.freeze({
  'flashcards-anki': Object.freeze({
    id: 'flashcards-anki', name: 'Flashcards', version: '1.3.0', apiVersion: 2,
    description: 'Anki exchange for Flashcards: import and export Anki CSV, make cards from tables, Q: and A: lines or {{hide:answer}} blanks, and check decks.',
    permissions: Object.freeze({ files: Object.freeze(['openCsv', 'saveCsv']) }),
  }),
});

module.exports = { BUILTIN_MANIFESTS };
