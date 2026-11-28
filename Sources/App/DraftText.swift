import SwiftUI
import Combine

/// The card text in the editor.
///
/// Typing changes `value` at once, so every read anywhere in the app is exact, but SwiftUI is
/// told only after a short pause in typing. Before, each keystroke re-laid-out the whole window
/// (sidebar, toolbars, inspector, preview) and kept the main thread busy longer than the gap
/// between keystrokes. Changes made by code (opening a card, Promote, Find & Replace, Zotero)
/// are announced at once. The remembered draft (UserDefaults "draft") is written on the same
/// pause, and at quit.
///
/// Typed changes are announced on `typing`, a separate signal the window itself doesn't observe:
/// only small views that follow the text (word count, tab title, card chips) redraw, never the whole
/// window, so a pause between words can't freeze the editor. Changes made by code bump `revision`.
final class DraftText: ObservableObject {
    /// Announced after each pause in typing, and on every change made by code.
    final class TypingSignal: ObservableObject {
        @Published fileprivate(set) var revision = 0
    }
    let typing = TypingSignal()

    static let key = "draft"
    /// How long typing must pause before the views that follow the text (word count, tab title,
    /// chips) catch up. Long enough that pauses between words never trigger it: any change in those
    /// views' size re-measures the window's layout (about 0.1 s), which would stall the next keystroke.
    static let typingPause: TimeInterval = 1.0
    static let fallback = "# Example Title\n\nMain content area for notes.\n- Keep it concise, or continue onto another card.\n- Use Markdown for formatting.\n\nSource: Book Title, p. 42\n\nTags: #quicknote #important"

    /// The current text, always up to date.
    private(set) var value: String
    /// Bumped when code changes the text: the whole window updates.
    @Published private(set) var revision = 0
    private var pending: DispatchWorkItem?
    private let defaults: UserDefaults
    private let pause: TimeInterval

    init(defaults: UserDefaults = .standard, pause: TimeInterval = DraftText.typingPause) {
        self.defaults = defaults
        self.pause = pause
        value = defaults.string(forKey: Self.key) ?? Self.fallback
    }

    /// A change made by code: views update now.
    func set(_ text: String) {
        pending?.cancel(); pending = nil
        guard !FastText.same(text, value) else { return }
        value = text
        save()
        revision &+= 1
        typing.revision &+= 1
    }

    /// A change typed in the editor: views update once typing pauses.
    func typed(_ text: String) {
        guard !FastText.same(text, value) else { return }
        value = text
        pending?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self else { return }
            self.pending = nil
            self.settle()
        }
        pending = work
        DispatchQueue.main.asyncAfter(deadline: .now() + pause, execute: work)
    }

    /// True while typed changes wait for the pause.
    var isSettling: Bool { pending != nil }

    /// Announces and saves typed changes now (before quitting).
    func flush() {
        guard let work = pending else { return }
        work.cancel(); pending = nil
        settle()
    }

    /// Typing paused: save the draft and let the views that follow the text catch up.
    private func settle() {
        save()
        typing.revision &+= 1
    }

    private func save() { defaults.set(value, forKey: Self.key) }
}

/// Redraws its content when typing pauses (DraftText.typing), without redrawing the whole window.
struct DraftObserving<Content: View>: View {
    @ObservedObject var typing: DraftText.TypingSignal
    @ViewBuilder let content: () -> Content
    var body: some View { content() }
}
