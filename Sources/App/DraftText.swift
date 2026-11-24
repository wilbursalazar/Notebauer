import Foundation
import Combine

/// The card text in the editor.
///
/// Typing changes `value` at once, so every read anywhere in the app is exact, but SwiftUI is
/// told only after a short pause in typing. Before, each keystroke re-laid-out the whole window
/// (sidebar, toolbars, inspector, preview) and kept the main thread busy longer than the gap
/// between keystrokes. Changes made by code (opening a card, Promote, Find & Replace, Zotero)
/// are announced at once. The remembered draft (UserDefaults "draft") is written on the same
/// pause, and at quit.
final class DraftText: ObservableObject {
    static let key = "draft"
    /// How long typing must pause before the rest of the window catches up.
    static let typingPause: TimeInterval = 0.15
    static let fallback = "# Example Title\n\nMain content area for notes.\n- Keep it concise, or continue onto another card.\n- Use Markdown for Obsidian.\n\nSource: Book Title, p. 42\n\nTags: #quicknote #important"

    /// The current text, always up to date.
    private(set) var value: String
    /// Bumped whenever views should read `value` again (at once for code, after a pause for typing).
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
        guard text != value else { return }
        value = text
        announce()
    }

    /// A change typed in the editor: views update once typing pauses.
    func typed(_ text: String) {
        guard text != value else { return }
        value = text
        pending?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self else { return }
            self.pending = nil
            self.announce()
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
        announce()
    }

    private func announce() {
        defaults.set(value, forKey: Self.key)
        revision &+= 1
    }
}
