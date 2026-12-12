# Daily Inbox

In an API v2 build, install the quick-capture folder and enable it. Open the command palette and choose **Capture a note** or **Capture a task**. Enter one line of Markdown. Newlines become spaces. Local date and time are taken when you submit.

The first entry creates Capture inbox YYYY-MM-DD.md at the vault root. Later entries append to that card only if its first line still matches the generated heading. Keep that heading intact. A different card with the same name and heading is indistinguishable from this inbox. Tasks use ordinary unchecked Markdown boxes for Task Roundup.

On a conflict, check the card and re-enter the item if needed. No draft is stored. There is no network access, background process or system-wide shortcut.

## Why this came next

[Obsidian Stats](https://www.obsidianstats.com/posts/2026-09-27-weekly-updates) ranked QuickAdd tenth with 29,645 downloads for September 20–26, 2026. That measures the whole plugin. [QuickAdd's capture workflow](https://quickadd.obsidian.guide/docs/Choices/CaptureChoice/) and [Logseq requests for journal capture](https://discuss.logseq.com/tag/quick-capture) give more specific evidence for a daily inbox.

Ranked above automatic scheduling and duplicate merging for daily usefulness, low maintenance and fit with existing commands. It reads a single dated card without scanning the vault. The built-in Quick Capture shortcut creates a separate card. Daily Inbox groups entries on one dated card and leaves that shortcut unchanged.

## Verification

Version 1.0.1 passed disposable folder installation and host tests for cancellation, blank input, note creation, task append, preservation of wiki links, a concurrent edit and an unrelated heading. Run `node --test addons/quick-capture/install.test.mjs` in the checkout. Interactive desktop and mobile checks remain open.

## On-device dictation

The capture prompt accepts text. It has no microphone or speech recognition API and cannot enforce local-only processing. If the operating system supplies dictation to the input field, the OS controls recognition and privacy. The add-on cannot verify whether that processing is offline. A guaranteed offline mode would need a native recognizer with a local-only capability check and no network fallback. Deferred pending separate approval.
