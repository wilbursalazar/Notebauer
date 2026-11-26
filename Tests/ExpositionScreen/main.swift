@testable import KasterApp
import AppKit
import SwiftUI

// Exposition's three panes: the outline, the writing centred in its pane (Bear-like: the text
// view spans the pane, the column sits in the middle), and the section's stack of cards.
// KASTER_SNAPSHOT_DIR saves a dark-mode PNG to compare with the design.
MainActor.assumeIsolated {
    _ = NSApplication.shared
    let manuscript = "# Introduction\n\nWhy this matters.\n\n# 1. Foundations\n\n## Historical evidence\n\nThe earliest witnesses describe images in churches long before the controversies began, and their descriptions agree on more than they differ.\n\n## Argument\n\n# Conclusion\n"
    let sections = ManuscriptOutline.sections(in: manuscript)
    let current = sections.first { $0.title == "Historical evidence" }
    func card(_ id: String, _ title: String, _ body: String) -> LibraryCard {
        LibraryCard(url: URL(fileURLWithPath: "/v/\(title).md"), path: "Zettel/\(title)", title: title, cardID: id, content: "# \(title)\n\n\(body)\n")
    }
    let cards = [card("21/1", "Primary testimony", "Eusebius describes an image of Christ he saw in Caesarea Philippi."),
                 card("21/2", "Historical context", "Pagan cities kept statues of benefactors; Christians knew the practice."),
                 card("34/1", "Critical literature", "Modern historians debate how widespread images were before 300.")]
    let editor = EditorState()
    let view = HStack(spacing: 0) {
        ExpositionOutline(sections: sections, current: current?.key, select: { _ in }).frame(width: 210)
        Divider()
        MarkdownEditor(text: .constant(manuscript), editor: editor, onFollowLink: { _ in },
                       typography: ExpositionStyle.typography(face: "serif", spacing: "comfortable"), columnWidth: 560)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        Divider()
        ExpositionStack(subtitle: current?.title, cards: cards, insert: { _ in }, cite: { _ in }, open: { _ in }, remove: { _ in },
                        attach: {}, drop: { _, _ in }) { EmptyView() }.frame(width: 290)
    }
    .frame(width: 1280, height: 760)
    .background(Color(nsColor: .windowBackgroundColor))
    let host = NSHostingView(rootView: view)
    host.frame = CGRect(x: 0, y: 0, width: 1280, height: 760)
    host.appearance = NSAppearance(named: .darkAqua)
    let window = NSWindow(contentRect: host.frame, styleMask: [.titled], backing: .buffered, defer: false)
    window.contentView = host
    window.appearance = NSAppearance(named: .darkAqua)
    RunLoop.main.run(until: Date().addingTimeInterval(1))
    host.layoutSubtreeIfNeeded()
    guard let text = editor.view else { fatalError("no editor") }
    // The column (560 pt) sits in the middle of the writing pane, which spans the space between the side panes.
    let pane = text.bounds.width
    precondition(pane > 700, "the text view spans the pane: \(pane)")
    precondition(abs(text.textContainerInset.width - floor((pane - 560) / 2)) < 1, "centred: inset \(text.textContainerInset.width) in \(pane)")
    precondition(abs((text.textContainer?.containerSize.width ?? 0) - (pane - 2 * text.textContainerInset.width)) < 2)
    if let dir = ProcessInfo.processInfo.environment["KASTER_SNAPSHOT_DIR"] {
        let rep = host.bitmapImageRepForCachingDisplay(in: host.bounds)!
        host.cacheDisplay(in: host.bounds, to: rep)
        try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: dir).appendingPathComponent("exposition.png"))
    }
    print("Exposition screen: outline, centred writing column, section stack")
}
