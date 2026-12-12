# Instapaper

Choose **Sync Instapaper bookmarks**. After the first successful sync you can request changes or the full list. Keep personal edits in place. The sync skips locally edited cards and preserves cards for deleted bookmarks.

## Verification

The API v2 folder installer and command host passed with a disposable vault. Simulated account responses for cancellation, token rejection, incremental requests, updates, manual edits and remote deletions. Live credentials were not used.

Run `node --test addons/instapaper/install.test.mjs` from the checkout. Interactive device checks remain separate.

Version 1.0.1 escapes standalone flashcard separators in bookmark descriptions and encodes literal braces in article links. The installer test checks that Notebauer’s flashcard parser ignores those imports. Use All bookmarks to refresh older, unedited cards if needed. Local edits are still skipped.
