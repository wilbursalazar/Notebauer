import SwiftUI
import PencilKit

/// A sketch on a card, drawn with Apple Pencil (or a finger). It's saved as a picture in the
/// vault's Attachments folder and placed in the card as an ordinary Markdown image, so it shows
/// on the Mac, in Obsidian and on the printed card. The drawing itself is kept beside the
/// picture (a hidden ".drawing" file), so it stays editable on iPad.
struct PadSketchRequest: Identifiable {
    let id = UUID()
    /// The picture being edited, and where its link sits in the card; nil for a new sketch.
    var editing: URL?
    var range: NSRange?
    var drawing = PKDrawing()
}

enum PadSketches {
    static func drawingURL(for image: URL) -> URL {
        image.deletingLastPathComponent().appendingPathComponent("." + image.deletingPathExtension().lastPathComponent + ".drawing")
    }

    /// The sketch whose image link is on the cursor's line, if it has its drawing beside it.
    static func sketch(at location: Int, in text: String, card: URL) -> (image: URL, range: NSRange)? {
        let ns = text as NSString
        guard ns.length > 0 else { return nil }
        let line = ns.paragraphRange(for: NSRange(location: min(location, ns.length - 1), length: 0))
        guard let regex = try? NSRegularExpression(pattern: "!\\[[^\\]]*\\]\\((<[^>]+>|[^)\\s]+)\\)") else { return nil }
        for match in regex.matches(in: text, range: line) {
            var source = ns.substring(with: match.range(at: 1))
            if source.hasPrefix("<") { source = String(source.dropFirst().dropLast()) }
            let decoded = source.removingPercentEncoding ?? source
            let image = card.deletingLastPathComponent().appendingPathComponent(decoded).standardizedFileURL
            if FileManager.default.fileExists(atPath: drawingURL(for: image).path) { return (image, match.range) }
        }
        return nil
    }

    /// The picture of a drawing: its strokes, trimmed with a margin, at twice screen scale.
    static func png(_ drawing: PKDrawing) -> Data? {
        let bounds = drawing.bounds.insetBy(dx: -16, dy: -16)
        guard !drawing.strokes.isEmpty, bounds.width > 0, bounds.height > 0 else { return nil }
        // Ink as it looks on paper (light), whatever the iPad's appearance.
        var image = UIImage()
        UITraitCollection(userInterfaceStyle: .light).performAsCurrent { image = drawing.image(from: bounds, scale: 2) }
        return image.pngData()
    }

    /// The Markdown link from a card to an attachment.
    static func link(to image: URL, from card: URL, root: URL) -> String {
        let cardFolder = KasterVault.relativePath(of: card.deletingLastPathComponent(), in: root) ?? ""
        let depth = cardFolder.isEmpty || cardFolder == "." ? 0 : cardFolder.split(separator: "/").count
        let target = KasterVault.relativePath(of: image, in: root) ?? image.lastPathComponent
        return "![Sketch](<" + String(repeating: "../", count: depth) + target + ">)"
    }
}

extension PadWorkspace {
    /// Saves a sketch for a card (new, or replacing the one being edited) and returns the
    /// Markdown to place in the card, or nil if nothing was drawn or saving failed.
    func saveSketch(_ drawing: PKDrawing, for card: URL, replacing existing: URL?) -> String? {
        guard let root, let png = PadSketches.png(drawing) else { return nil }
        let folder = root.appendingPathComponent(VaultImport.attachmentsFolder, isDirectory: true)
        let image: URL
        if let existing { image = existing } else {
            let formatter = DateFormatter()
            formatter.locale = Locale(identifier: "en_US_POSIX")
            formatter.dateFormat = "yyyy-MM-dd HHmm"
            image = KasterVault.uniqueURL(in: folder, filename: "Sketch \(formatter.string(from: Date())).png")
        }
        let sidecar = PadSketches.drawingURL(for: image)
        var steps: [VaultChange.Step] = []
        if !FileManager.default.fileExists(atPath: folder.path) { steps.append(.makeFolder(folder.path)) }
        steps.append(.write(image.path, png))
        steps.append(.write(sidecar.path, drawing.dataRepresentation()))
        do {
            try changes.apply(VaultChange(summary: existing == nil ? "Add a sketch" : "Edit a sketch", steps: steps))
            status = existing == nil ? "Added the sketch to Attachments." : "Updated the sketch."
            return PadSketches.link(to: image, from: card, root: root)
        } catch {
            status = "Couldn't save the sketch: \(error.localizedDescription)"
            return nil
        }
    }
}

/// The sketch pad: a card-shaped page to draw on, with Apple's Pencil tools.
struct PadSketchSheet: View {
    let request: PadSketchRequest
    let done: (PKDrawing) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var drawing: PKDrawing
    @AppStorage("kasterPadBoardFingerDraws") private var fingerDraws = false
    private var fingerDrawsHere: Bool { fingerDraws || PadDevice.isPhone }

    init(request: PadSketchRequest, done: @escaping (PKDrawing) -> Void) {
        self.request = request
        self.done = done
        _drawing = State(initialValue: request.drawing)
    }

    var body: some View {
        NavigationStack {
            PadSketchCanvas(drawing: $drawing, fingerDraws: fingerDrawsHere)
                .background(Color.white)
                .clipShape(RoundedRectangle(cornerRadius: 8))
                .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Color.black.opacity(0.15)))
                .aspectRatio(5.0 / 3.0, contentMode: .fit)
                .padding(PadDevice.isPhone ? 8 : 24)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Color(uiColor: .secondarySystemBackground))
                .navigationTitle(request.editing == nil ? "New Sketch" : "Edit Sketch").navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                    if !PadDevice.isPhone { ToolbarItem(placement: .principal) {
                        Toggle(isOn: $fingerDraws) { Label("Draw with Finger", systemImage: "hand.draw") }.toggleStyle(.button)
                    } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button(request.editing == nil ? "Add to Card" : "Update") { done(drawing); dismiss() }.disabled(drawing.strokes.isEmpty)
                    }
                }
        }
    }
}

/// PencilKit for SwiftUI, with the tool palette shown while it's on screen.
struct PadSketchCanvas: UIViewRepresentable {
    @Binding var drawing: PKDrawing
    let fingerDraws: Bool

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> PKCanvasView {
        let canvas = PKCanvasView()
        canvas.drawing = drawing
        canvas.backgroundColor = .clear
        canvas.isOpaque = false
        canvas.delegate = context.coordinator
        canvas.drawingPolicy = fingerDraws ? .anyInput : .pencilOnly
        // A paper card: dark ink on white, whatever the theme.
        canvas.overrideUserInterfaceStyle = .light
        let pen = PKInkingTool(.pen, color: .black, width: 3)
        canvas.tool = pen
        context.coordinator.tools.colorUserInterfaceStyle = .light
        context.coordinator.tools.selectedTool = pen
        context.coordinator.tools.setVisible(true, forFirstResponder: canvas)
        context.coordinator.tools.addObserver(canvas)
        DispatchQueue.main.async { canvas.becomeFirstResponder() }
        return canvas
    }

    func updateUIView(_ canvas: PKCanvasView, context: Context) {
        context.coordinator.parent = self
        canvas.drawingPolicy = fingerDraws ? .anyInput : .pencilOnly
    }

    final class Coordinator: NSObject, PKCanvasViewDelegate {
        var parent: PadSketchCanvas
        let tools = PKToolPicker()
        init(_ parent: PadSketchCanvas) { self.parent = parent }
        func canvasViewDrawingDidChange(_ canvasView: PKCanvasView) { parent.drawing = canvasView.drawing }
    }
}
