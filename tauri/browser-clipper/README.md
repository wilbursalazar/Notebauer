# Send to Notebauer

1. Open Notebauer and enable **Settings → General → Browser Clipper**. Copy the pairing code.
2. In Chromium, load the `chromium` directory as an unpacked extension. In Firefox or LibreWolf, use `about:debugging` to load `firefox/manifest.json` as a temporary extension.
3. Open the extension's options, enter the pairing code, and save it.
4. On an HTTP or HTTPS page, right-click and choose **Send to Notebauer**. A selection sends the passage with its source. Without a selection, the extension captures the page's main readable text and citation details.
5. Review the Research card in Notebauer and select **Save Card**. Leave **Save a searchable PDF of the page** enabled to archive the readable page and its headings under `Attachments/Web Clips`. You can open the archived copy from the card’s citation, even offline.

Notebauer needs to be running while clips are sent. The extension sends to the paired Notebauer instance on the same computer. Disabling Browser Clipper revokes the pairing code.
