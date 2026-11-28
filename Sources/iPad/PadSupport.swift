import SwiftUI
import UIKit

/// The open cards as Core's card changes see them: the main card is the "active" one (saved
/// first, then changed in place); a card open beside it is protected from changes.
struct PadOpenCards: OpenCardState {
    let workspace: PadWorkspace
    // Card changes run on the main thread (from the screens), where the workspace lives.
    private func onMain<T>(_ body: @MainActor () -> T) -> T { MainActor.assumeIsolated(body) }
    var vaultRoot: URL? { onMain { workspace.root } }
    var activeMode: String { "markdown" }
    var openURLs: [String: URL] {
        onMain {
            var urls: [String: URL] = [:]
            if let main = workspace.main { urls["markdown"] = main.url }
            if let beside = workspace.beside { urls["beside"] = beside.url }
            return urls
        }
    }
    var activeDiskSnapshot: Data? { onMain { workspace.main?.baseline } }
    var activeDraft: String { onMain { workspace.main?.text ?? "" } }
    var activeSaved: String? { onMain { workspace.main.map { String(decoding: $0.baseline, as: UTF8.self) } } }
    func saveActiveCard() -> Bool { onMain { workspace.main?.save(rename: false) ?? true } }
    func pauseAutosave() { onMain { workspace.main?.pauseAutosave() } }
}

/// On iPad the questions are asked before the change starts (sheets and alerts don't block), so
/// the answers are handed to Core ready-made.
struct PadPrompts: CardActionPrompts {
    var title: String?
    func confirmDuplicateWithoutID() -> Bool { true }
    func newTitle(current: String) -> String? { title }
    func confirmTrash(_ url: URL, closesOpenCard: Bool) -> Bool { true }
}

/// Colour labels on iPad.
extension CardLabel {
    var color: Color {
        switch self {
        case .red: return .red
        case .orange: return .orange
        case .yellow: return .yellow
        case .green: return .green
        case .blue: return .blue
        case .purple: return .purple
        }
    }
    var title: String { rawValue.capitalized }
}

/// Soft, quick motion, off when the iPad is set to reduce motion.
enum PadMotion {
    static var reduce: Bool { UIAccessibility.isReduceMotionEnabled }
    static var pane: Animation? { reduce ? nil : .timingCurve(0, 0.55, 0.45, 1, duration: 0.2) }
    static var list: Animation? { reduce ? nil : .easeInOut(duration: 0.22) }
}

/// A name asked for in an alert (New Folder, Rename…).
struct PadNamePrompt: Identifiable {
    let id = UUID()
    let title: String
    let message: String
    var initial = ""
    var action = "OK"
    let done: (String) -> Void
}

extension View {
    /// Shows a `PadNamePrompt` as an alert with a text field.
    func namePrompt(_ prompt: Binding<PadNamePrompt?>) -> some View {
        modifier(NamePromptModifier(prompt: prompt))
    }
}

private struct NamePromptModifier: ViewModifier {
    @Binding var prompt: PadNamePrompt?
    @State private var text = ""
    func body(content: Content) -> some View {
        content
            .alert(prompt?.title ?? "", isPresented: Binding(get: { prompt != nil }, set: { if !$0 { prompt = nil } }), presenting: prompt) { current in
                TextField("Name", text: $text)
                Button("Cancel", role: .cancel) { prompt = nil }
                Button(current.action) {
                    let value = text.trimmingCharacters(in: .whitespacesAndNewlines)
                    prompt = nil
                    if !value.isEmpty { current.done(value) }
                }
            } message: { current in Text(current.message) }
            .onChange(of: prompt?.id) { _, _ in text = prompt?.initial ?? "" }
    }
}

/// Card paths dragged within Kaster travel as text: "kaster-card:<vault path>" per line.
enum PadDrag {
    static let prefix = "kaster-card:"
    static func text(_ paths: [String]) -> String { paths.map { prefix + $0 }.joined(separator: "\n") }
    static func paths(in text: String) -> [String] {
        text.split(separator: "\n").compactMap { line in line.hasPrefix(prefix) ? String(line.dropFirst(prefix.count)) : nil }
    }
    /// Reads dragged card paths from drop providers (nil if the drop holds none).
    static func load(_ providers: [NSItemProvider], done: @escaping ([String]) -> Void) -> Bool {
        let texts = providers.filter { $0.canLoadObject(ofClass: NSString.self) }
        guard !texts.isEmpty else { return false }
        let group = DispatchGroup()
        var found: [String] = []
        let lock = NSLock()
        for provider in texts {
            group.enter()
            _ = provider.loadObject(ofClass: NSString.self) { object, _ in
                if let text = object as? String { lock.lock(); found += paths(in: text); lock.unlock() }
                group.leave()
            }
        }
        group.notify(queue: .main) { done(found) }
        return true
    }
}

extension KasterMode {
    /// The symbol for this kind of card in menus.
    var padSymbol: String {
        switch self {
        case .zettel: return "number"
        case .research: return "quote.opening"
        case .quick: return "bolt"
        default: return "doc.text"
        }
    }
}

/// Which kind of device Kaster is running on.
enum PadDevice {
    @MainActor static var isPhone: Bool { UIDevice.current.userInterfaceIdiom == .phone }
}
