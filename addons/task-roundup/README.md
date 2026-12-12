# Task Roundup

Run **Collect open tasks** in an API v2 build with an open search index. Choose **By source** for the original grouping or **By due date** for an agenda. Open the new card and follow source links to check off work. Each run produces an independent snapshot. Originals stay unchanged.

Recognizes unchecked Markdown list items, including numbered lists, and skips fenced code. Only the first line of each task is collected. Indented code can look like a nested task. Paths with link delimiters appear as text. No background scheduling or remote services.

## Due dates

Add one deadline to an unchecked task. These examples all use the same calendar day.

    - [ ] Read chapter four 📅 2027-01-08
    - [ ] Send notes due: 2027-01-08
    - [ ] Review outline [due:: 2027-01-08]

Use YYYY-MM-DD with two-digit months and days. The agenda groups overdue, due today and upcoming work by local calendar date, earliest first. Tasks with invalid or multiple markers appear under **Check dates**. Dates without a marker are left under **No due date**. The agenda is a snapshot. Run the command again for a fresh view.

Tasks can come from Daily Inbox or Zotero Reading List. The roundup does not copy checkboxes or turn cloze text into new flashcards. Follow the source link to update the task.

[Obsidian Tasks](https://www.obsidianstats.com/plugins/obsidian-tasks-plugin) and [Logseq query questions](https://discuss.logseq.com/t/overdue-tasks-woes/28600) motivated a command that requires no query syntax. It pages through the local index and reads only matching cards after confirmation.

[Overdue task requests in Logseq](https://discuss.logseq.com/t/show-tasks-todos-with-a-date-in-the-respective-journal-note/1245) and [Obsidian Tasks date filters](https://publish.obsidian.md/tasks/Queries/Filters) support prioritizing date grouping over recurring reminders. Grouping uses the existing scan and a local sort. It requires no additional permissions or persistent scheduler.

Version 1.1.0 passed leap-day, invalid-date, conflicting deadline and flashcard isolation checks under America/Los_Angeles and Pacific/Auckland. The source view passed the folder installer and host test with 101 candidate cards, cancellation, no matches, fenced examples and a missing source. Run `node --test addons/task-roundup/install.test.mjs` from the checkout. No interactive device test yet.
