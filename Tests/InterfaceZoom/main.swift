@testable import NotebauerApp
import AppKit
import PDFKit
import SwiftUI

private struct LibraryColumn: View {
    @Environment(\.interfaceScale) var scale
    var body: some View { Text("Library").frame(width: 140 * scale) }
}

@main struct InterfaceZoomCheck {
    @MainActor static func main() {
        NSApplication.shared.setActivationPolicy(.prohibited)
        let suite = "NotebauerZoomTest-\(UUID())"
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }
        defaults.set(2.5, forKey: "notebauerEditorScale") // Old whole-window zoom must not carry over.
        let editor = EditorState()
        var draft = "Write here"
        let data = CardDocument(text: draft, portrait: false, fontSize: 9).pdf()!
        let host = NSHostingView(rootView:
            HStack(spacing: 0) {
                LibraryColumn()
                MarkdownEditor(text: Binding(get: { draft }, set: { draft = $0 }), editor: editor, onFollowLink: { _ in })
                PDFPreview(data: data, onFollowLink: { _ in })
            }
            .modifier(WorkspaceZoom(showLibrary: true, showFiles: false))
            .defaultAppStorage(defaults)
        )
        let window = NSWindow(contentRect: CGRect(x: -4000, y: 0, width: 1200, height: 660),
                              styleMask: [.borderless], backing: .buffered, defer: false)
        window.contentView = host
        window.alphaValue = 0
        window.orderBack(nil)
        func settle() {
            RunLoop.main.run(until: Date().addingTimeInterval(0.15))
            host.layoutSubtreeIfNeeded()
        }
        func preview(in view: NSView) -> StablePDFPreviewView? {
            if let found = view as? StablePDFPreviewView { return found }
            return view.subviews.lazy.compactMap(preview(in:)).first
        }
        settle()
        guard let field = editor.view, let pdf = preview(in: host), let sheet = pdf.pagesView.document else {
            fatalError("The native editor and card preview must mount")
        }
        func pageWidth() -> CGFloat { pdf.pagesView.convert(pdf.pagesView.pageRects[0], to: nil).width }
        func fontSize() -> CGFloat { (field.textStorage!.attribute(.font, at: 0, effectiveRange: nil) as! NSFont).pointSize }
        let originalFont = fontSize()
        precondition(originalFont == 15)
        let originalWidth = pageWidth()
        let originalBounds = sheet.page(at: 0)!.bounds(for: .mediaBox)
        for zoom in [1.3, 0.85, 2.5, 1.0] {
            defaults.set(zoom, forKey: EditorTextScale.key)
            settle()
            precondition(editor.view === field && pdf.pagesView.document === sheet, "Zoom must preserve editor and PDF identity")
            precondition(abs(field.convert(CGSize(width: 1, height: 1), to: nil).width - 1) < 0.01,
                         "The editor always draws in native display coordinates")
            precondition(abs(fontSize() - originalFont * zoom) < 0.01, "Zoom changes the native type size")
            precondition(abs(pdf.convert(CGSize(width: 1, height: 1), to: nil).width - 1) < 0.01,
                         "The live PDF renderer stays at native scale")
            precondition(abs(pageWidth() - originalWidth) < 2, "The printed font on screen must stay the same size while zooming the UI")
            precondition(sheet.page(at: 0)!.bounds(for: .mediaBox) == originalBounds)
        }
        defaults.set(1.3, forKey: EditorTextScale.key)
        settle()
        let point = field.convert(CGPoint(x: field.bounds.midX, y: 32), to: host.superview)
        let hit = host.hitTest(point)
        precondition(hit === field || hit?.isDescendant(of: field) == true, "A click reaches the scaled editor")
        field.setSelectedRange(NSRange(location: 0, length: 5))
        editor.wrap("**")
        precondition(draft == "**Write** here" && window.firstResponder === field)
        window.setContentSize(.init(width: 1000, height: 650))
        settle()
        precondition(abs(pageWidth() - originalWidth) > 2, "Resizing the window must refit the preview")
        let long = String(repeating: "A paragraph of prose.\n\n", count: 300) + "## Heading"
        field.insertText(long, replacementRange: NSRange(location: 0, length: (field.string as NSString).length))
        field.insertText("!", replacementRange: NSRange(location: (field.string as NSString).length, length: 0))
        precondition(draft == long + "!", "A burst must reach the document before deferred styling")
        RunLoop.main.run(until: Date().addingTimeInterval(0.3))
        let heading = field.textStorage!.attribute(.font, at: (draft as NSString).length - 1, effectiveRange: nil) as! NSFont
        precondition(abs(heading.pointSize - 21 * 1.3) < 0.1, "Deferred Markdown styling uses the current zoom and latest text")
        print("Proportional workspace zoom preserves native editing, hit testing, PDF display and paper size")
    }
}
