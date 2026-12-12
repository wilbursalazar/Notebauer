# Notion / Excel

For **Import a Notion page**, supply the link or page ID and grant your connection access. CSV and Excel commands work without a Notion account. Choose the worksheet to import or a table to export.

## Verification

The API v2 folder installer and command host passed with a disposable vault. Used simulated Notion responses to verify rejection of incomplete pages and successful full imports. The installer test uses the real Markdown and CSV parsers with simulated worksheet selection and save dialogs. A separate local XLSX converter check preserved A|B and 001 on disk. Live credentials were not used.

Run `node --test addons/notion-excel/install.test.mjs` from the checkout. Interactive device checks remain separate.
