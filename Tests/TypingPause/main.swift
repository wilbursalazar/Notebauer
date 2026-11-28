@testable import NotebauerApp
import AppKit

// Typing stays in the editor: the text is always exact, but views (and the remembered draft) hear
// about typed changes only after a short pause. Changes made by code are announced at once.
func spin(_ seconds: TimeInterval) { RunLoop.main.run(until: Date().addingTimeInterval(seconds)) }

let suite = "notebauer-typing-pause-\(UUID().uuidString)"
let defaults = UserDefaults(suiteName: suite)!
defer { defaults.removePersistentDomain(forName: suite) }

// A first launch shows the sample card; an existing draft comes back.
precondition(DraftText(defaults: defaults).value == DraftText.fallback)
precondition(DraftText.typingPause >= 0.5, "text-following views wait for a real pause, not the gap between words")
defaults.set("# Remembered\n", forKey: DraftText.key)
let draft = DraftText(defaults: defaults, pause: 0.1)
precondition(draft.value == "# Remembered\n")

// `typing` is what the small text-following views watch; `revision` makes the whole window redraw.
var announced = 0, windowUpdates = 0
let watch = draft.typing.$revision.dropFirst().sink { _ in announced += 1 }
let window = draft.$revision.dropFirst().sink { _ in windowUpdates += 1 }

// Keystrokes: the value is exact at once; nothing is announced or saved during the burst.
for text in ["# R", "# Re", "# Rem"] { draft.typed(text); spin(0.03) }
precondition(draft.value == "# Rem" && announced == 0 && draft.isSettling, "no update per keystroke")
precondition(defaults.string(forKey: DraftText.key) == "# Remembered\n", "the draft is saved after the pause, not per keystroke")
// The pause: one announcement, and the draft is saved.
spin(0.2)
precondition(announced == 1 && !draft.isSettling && defaults.string(forKey: DraftText.key) == "# Rem", "one update once typing pauses")
precondition(windowUpdates == 0, "typing never redraws the whole window")

// A change made by code is announced and saved at once, and cancels a pending typed update.
draft.typed("# Typed")
draft.set("# Opened card\n")
precondition(announced == 2 && windowUpdates == 1 && defaults.string(forKey: DraftText.key) == "# Opened card\n" && !draft.isSettling, "code changes redraw the window at once")
spin(0.2)
precondition(announced == 2, "the cancelled typed update doesn't fire later")

// Setting the same text changes nothing.
draft.set("# Opened card\n"); draft.typed("# Opened card\n")
precondition(announced == 2 && !draft.isSettling)

// Quitting mid-burst saves what was typed.
draft.typed("# Last words")
draft.flush()
precondition(announced == 3 && defaults.string(forKey: DraftText.key) == "# Last words" && !draft.isSettling)
draft.flush()
precondition(announced == 3, "flush with nothing pending does nothing")
precondition(windowUpdates == 1, "typing and flushing never redraw the whole window")
withExtendedLifetime(watch) {}; withExtendedLifetime(window) {}

// The preview tells an edit to the text from new settings or another card (LaTeX waits longer for edits).
let base = TypesetPreview.Request(text: "# A", cardURL: nil, portrait: false, fontSize: 9, dotGrid: false, engine: .typst, wantsDocument: false)
var edited = base; edited.text = "# AB"
precondition(edited.sameSettings(as: base), "a text edit is recognised")
precondition(!base.sameSettings(as: base), "nothing changed: no new render")
var resized = edited; resized = TypesetPreview.Request(text: "# AB", cardURL: nil, portrait: false, fontSize: 12, dotGrid: false, engine: .typst, wantsDocument: false)
precondition(!resized.sameSettings(as: base), "a new text size renders at once")
let other = TypesetPreview.Request(text: "# AB", cardURL: URL(fileURLWithPath: "/vault/Other.md"), portrait: false, fontSize: 9, dotGrid: false, engine: .typst, wantsDocument: false)
precondition(!other.sameSettings(as: base), "another card renders at once")

print("Typing pause: exact text, one update and one draft save per pause, code changes at once, quit saves, edits recognised passed")
