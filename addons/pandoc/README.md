# Pandoc

Use **Import Word or OpenDocument** or **Export card with Pandoc** on a desktop with Pandoc installed. Document conversion can lose complex formatting.

## Verification

The API v2 folder installer and command host passed with a disposable vault. Converted a disposable Markdown card to both DOCX and ODT and imported both through the desktop file service. Unicode and bold text survived. Cancellation and a missing file were also tested. The file chooser was simulated. This test needs Pandoc installed.

Run `node --test addons/pandoc/install.test.mjs` from the checkout. Interactive device checks remain separate.
