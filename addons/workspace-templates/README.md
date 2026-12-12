# Workspace Templates

Install this folder and enable Workspace Templates. Open the desktop new-card picker. The four templates appear alongside Idea, Reading and Index. This API v1 add-on has no commands, network calls, file permissions or background work. Disabling it removes the choices while preserving saved cards.

## Four ways to start

- **Compare sources** creates a research card. Replace the heading with your question, record each passage and page, and explain where the evidence differs.
- **Recall practice** creates a research card. Add a space and your text after each Q: and A: marker. For example, write `Q: Largest planet?` followed on the next line by `A: Jupiter`. With Anki Bridge enabled, save the note and run **Make flashcards from Q: and A: lines**.
- **Decision record** creates a quick card. Record the choice, the alternative you ruled out and when to revisit it.
- **Weekly review** creates a quick card. Identify what changed, what to carry forward and the first action for next week.

Complete an empty checkbox with a space followed by the action. With Task Roundup enabled, run **Collect open tasks** to find filled actions. Blank lines are ignored. Neither companion add-on is required.

## Priorities and evidence

1. Comparing sources and recall practice come first for research and study. [An Obsidian and Zotero workflow](https://forum.obsidian.md/t/academic-note-taking-and-making-system-with-the-zettelkasten-method-obsidian-zotero/64941) demonstrates repeated source-note structures. [Obsidian to Anki](https://github.com/ObsidianToAnki/Obsidian_to_Anki/wiki/Question-answer-style) documents a reusable question-and-answer pattern. These templates complement the existing single-source Reading card.
2. Weekly review and decision records address recurring planning work. [Obsidian users describe weekly review templates](https://forum.obsidian.md/t/a-small-weekly-review-ship-log-workflow-folder-layout-two-templates-worked-example/119489) and [Logseq users discuss dated tasks](https://discuss.logseq.com/t/show-tasks-todos-with-a-date-in-the-respective-journal-note/1245). These are qualitative examples of related needs. Demand within Notebauer has not been measured.

Static templates use the existing picker and draft engine, so there is no recurring vault scan or scheduling dependency. All four require only Markdown maintenance.

## Verification

Version 1.0.0 passed folder installation, registration, portrait and landscape draft creation, save and reopen, filename collision protection and unload checks. A separate disposable-vault test passed with Anki Bridge and Task Roundup. Run `node --test addons/workspace-templates/install.test.mjs`. Interactive picker and print layout have not been visually verified.
