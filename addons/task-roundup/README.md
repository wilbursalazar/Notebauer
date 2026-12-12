# Task Roundup

Run **Collect open tasks** in an API v2 build with an open search index. Confirm the candidate count. Open the new Task roundup card and follow source links to check off work. Each run produces an independent snapshot. Originals stay unchanged.

Recognizes unchecked Markdown list items, including numbered lists, and skips fenced code. Only the first line of each task is collected. Indented code can look like a nested task. Paths with link delimiters appear as text. No scheduling, date parsing or remote services.

[Obsidian Tasks](https://www.obsidianstats.com/plugins/obsidian-tasks-plugin) and [Logseq query questions](https://discuss.logseq.com/t/overdue-tasks-woes/28600) motivated a command that requires no query syntax. It pages through the local index and reads only matching cards after confirmation.

Version 1.0.0 passed the folder installer and host test with 101 candidate cards, cancellation, no matches, fenced examples and a missing source. Run `node --test addons/task-roundup/install.test.mjs` from the checkout. No interactive device test yet.
