# Duplicate Review

Run **Find duplicate card titles**. Open the new Duplicate review card to compare paths. The command ignores case, repeated spaces and Unicode composition differences. It preserves accents. Matching titles are leads for review, never proof of identical content. Paths containing link delimiters appear as text. No original card is edited.

## Priorities for the first release

1. Duplicate review. [Anki users compare across decks](https://forums.ankiweb.net/t/made-an-addon-for-finding-duplicates-across-different-decks-and-fields/71641) and [Zotero users want location context when deciding what to keep](https://forums.zotero.org/discussion/135100/duplicate-collection-listing-library). High practical value after imports. One API v1 list call, no card body reads, low maintenance.
2. Task roundup. [Obsidian Tasks reviews](https://www.obsidianstats.com/plugins/obsidian-tasks-plugin) and [Logseq overdue query difficulties](https://discuss.logseq.com/t/overdue-tasks-woes/28600) suggest value in collecting work across notes. API v2 can narrow reads to checkbox candidates. Markdown variation adds moderate maintenance.
3. Cross-field duplicate merging. [AnkiWeb lists multiple merge tools](https://ankiweb.net/shared/addons). Useful for cleanup but comparing bodies increases I/O and the current API lacks transactional merge and undo. Deferred to protect source cards.
4. Recurring deadline scheduling. Useful for planning, but date conventions vary and the current command API lacks a background scheduler. Defer automatic reminders.

These are qualitative signals from other communities. They do not measure demand among Notebauer users.

## Verification

Version 1.0.0 passed the folder installer and host test with disposable data, including empty results, accent handling and cross-folder matches. Run `node --test addons/duplicate-review/install.test.mjs` from the checkout. No interactive device test yet.

## External deep links

Review links such as [[/Folder/Card.md]] resolve within Notebauer. An external link that opens a card from another app needs OS registration and app routing. The desktop notebauer scheme serves internal resources. Finder's Open With can open an existing file in the active vault, but the add-on API exposes neither external URL handling nor card navigation. No working external URI is advertised. A future host implementation would need to identify the vault, resolve a stable card identifier, and reject paths outside that vault. Deferred pending separate approval.
