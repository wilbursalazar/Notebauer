import SwiftUI
import AppKit

// MARK: The floating highlight menu (PDFs and books)

/// What the floating menu is for: a fresh selection, or a highlight you clicked. `rect` is the
/// passage's bounds in the reader's coordinates (top-left origin).
struct ReaderMenuState: Equatable {
    var rect: CGRect
    var text: String
    var existing: ReaderHighlight?
    /// Open with the note field showing (⌘⇧E).
    var withNote = false
    let id = UUID()
}

/// A small bar over the passage: colours to highlight (or recolour), Card, Note, Copy, and for a
/// highlight you clicked, Delete. Notes are typed right in the bar.
struct HighlightMenu: View {
    let state: ReaderMenuState
    let currentColor: String
    let hasCard: Bool
    /// New selection: highlight in this colour (with the note, if typed). Existing: recolour.
    let onColor: (String) -> Void
    /// New selection: highlight + card. Existing: make its card, or open it.
    let onCard: (String?) -> Void
    /// Saves a note: new selection = highlight with the note; existing = change its note.
    let onNote: (String) -> Void
    let onDelete: (() -> Void)?
    let onDismiss: () -> Void
    @State private var noteOpen = false
    @State private var note = ""
    @FocusState private var noteFocused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 10) {
                ForEach(ReaderHighlight.colors, id: \.self) { hex in
                    Button { onColor(hex) } label: {
                        Circle().fill(Color(nsColor: ReaderView.nsColor(hex)))
                            .frame(width: 16, height: 16)
                            .overlay(Circle().stroke(Color.primary.opacity(isChosen(hex) ? 0.7 : 0), lineWidth: 2).padding(-3))
                    }
                    .buttonStyle(.plain)
                    .help(state.existing == nil ? "Highlight in \(ReaderDrawing.colorName(hex))" : "Change to \(ReaderDrawing.colorName(hex))")
                }
                Divider().frame(height: 18)
                Button { onCard(noteOpen ? note : nil) } label: {
                    Label(hasCard ? "Open Card" : "Card", systemImage: hasCard ? "doc.text" : "rectangle.badge.plus")
                }
                .help(hasCard ? "Open the card made from this highlight" : "Highlight and make a card (⌘E)")
                Button { withAnimation(.easeOut(duration: 0.12)) { noteOpen.toggle() }; if noteOpen { noteFocused = true } } label: {
                    Label("Note", systemImage: state.existing?.hasNote == true ? "note.text" : "square.and.pencil")
                }
                .help("Add a note: it's kept with the highlight and written into the card")
                Button {
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(state.text, forType: .string)
                    onDismiss()
                } label: { Image(systemName: "doc.on.doc") }.help("Copy the passage")
                if let onDelete {
                    Button(role: .destructive, action: onDelete) { Image(systemName: "trash") }.help("Delete this highlight (its card stays)")
                }
            }
            .labelStyle(.titleAndIcon)
            .lineLimit(1)
            .fixedSize()
            if noteOpen {
                HStack(spacing: 6) {
                    TextField("Your note on this passage", text: $note, axis: .vertical)
                        .textFieldStyle(.roundedBorder).lineLimit(1...5).frame(width: 300)
                        .focused($noteFocused)
                        .onSubmit { onNote(note) }
                    Button(state.existing == nil ? "Highlight" : "Save") { onNote(note) }.keyboardShortcut(.defaultAction)
                }
            }
        }
        .buttonStyle(.borderless)
        .font(.system(size: 12))
        .padding(.horizontal, 10).padding(.vertical, 7)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 9))
        .overlay(RoundedRectangle(cornerRadius: 9).stroke(Color.primary.opacity(0.12)))
        .shadow(color: .black.opacity(0.18), radius: 8, y: 3)
        .onAppear {
            note = state.existing?.note ?? ""
            noteOpen = state.withNote
            if state.withNote { DispatchQueue.main.async { noteFocused = true } }
        }
        .onExitCommand(perform: onDismiss)
    }

    private func isChosen(_ hex: String) -> Bool { (state.existing?.color ?? "") == hex }
}

/// Places the menu just above the passage (below it when there's no room), inside the reader.
struct HighlightMenuPlacement<Content: View>: View {
    let rect: CGRect
    let size: CGSize
    @ViewBuilder let content: () -> Content
    @State private var menuSize = CGSize(width: 330, height: 40)

    var body: some View {
        let above = rect.minY - menuSize.height - 8
        let y = above > 4 ? above : min(rect.maxY + 8, size.height - menuSize.height - 4)
        let x = min(max(4, rect.midX - menuSize.width / 2), max(4, size.width - menuSize.width - 4))
        content()
            .fixedSize()
            .background(GeometryReader { proxy in Color.clear.onAppear { menuSize = proxy.size }.onChange(of: proxy.size) { menuSize = $0 } })
            .offset(x: x, y: y)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .transition(.opacity)
    }
}

// MARK: The highlight list (PDFs and books)

/// The highlights beside the page: tap to go there; each has its card (or Make Card), its note,
/// and a menu to recolour, edit the note, or delete it.
struct ReaderHighlightList: View {
    @ObservedObject var model: ReaderModel
    let cards: [LibraryCard]
    let emptyHint: String
    let makeCard: (ReaderHighlight) -> Void
    let openCard: (String) -> Void
    @State private var editing: ReaderHighlight?
    @State private var noteText = ""

    var body: some View {
        List {
            Section("Highlights (\(model.highlights.count))") {
                if model.highlights.isEmpty {
                    Text(emptyHint).font(.caption).foregroundStyle(.secondary)
                }
                ForEach(model.highlights) { highlight in row(highlight) }
            }
        }
        .listStyle(.sidebar)
        .sheet(item: $editing) { highlight in
            VStack(alignment: .leading, spacing: 10) {
                Text("Note").font(.headline)
                Text(highlight.kind == .area ? "Figure" : highlight.text).font(.callout).foregroundStyle(.secondary).lineLimit(3)
                TextEditor(text: $noteText).font(.body).frame(width: 380, height: 120)
                    .overlay(RoundedRectangle(cornerRadius: 5).stroke(Color.secondary.opacity(0.3)))
                HStack {
                    Spacer()
                    Button("Cancel") { editing = nil }.keyboardShortcut(.cancelAction)
                    Button("Save") {
                        let target = highlight, text = noteText
                        editing = nil
                        Task { @MainActor in await model.change(target, note: text) }
                    }.keyboardShortcut(.defaultAction)
                }
            }
            .padding(18)
        }
    }

    private func row(_ highlight: ReaderHighlight) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                Circle().fill(Color(nsColor: ReaderView.nsColor(highlight.color))).frame(width: 8, height: 8)
                Text(location(highlight)).font(.caption.monospacedDigit()).foregroundStyle(.secondary).lineLimit(1)
                Spacer()
                if let card = model.card(for: highlight, in: cards) {
                    Button { openCard(card) } label: { Label("Card", systemImage: "doc.text") }.buttonStyle(.borderless).font(.caption)
                        .help((card as NSString).lastPathComponent)
                } else {
                    Button { makeCard(highlight) } label: { Label("Make Card", systemImage: "rectangle.badge.plus") }
                        .buttonStyle(.borderless).font(.caption)
                }
            }
            Text(highlight.kind == .area ? "Figure" : highlight.text).font(.callout).lineLimit(3)
            if highlight.hasNote {
                Text(highlight.note ?? "").font(.caption).foregroundStyle(.secondary).lineLimit(3)
                    .padding(.leading, 8).overlay(alignment: .leading) { Rectangle().fill(Color.secondary.opacity(0.4)).frame(width: 2) }
            }
        }
        .padding(.vertical, 2)
        .contentShape(Rectangle())
        .onTapGesture { model.show(highlight) }
        .contextMenu {
            Button { noteText = highlight.note ?? ""; editing = highlight } label: { Label(highlight.hasNote ? "Edit Note…" : "Add Note…", systemImage: "square.and.pencil") }
            Menu("Colour") {
                ForEach(ReaderHighlight.colors, id: \.self) { hex in
                    Button(ReaderDrawing.colorName(hex)) { Task { @MainActor in await model.change(highlight, color: hex) } }
                }
            }
            Divider()
            Button(role: .destructive) { Task { @MainActor in await model.remove(highlight) } } label: { Label("Delete Highlight", systemImage: "trash") }
        }
    }

    private func location(_ highlight: ReaderHighlight) -> String {
        if model.book != nil { return highlight.pageLabel.isEmpty ? "ch. \(highlight.pageIndex + 1)" : (Int(highlight.pageLabel) != nil ? "p. " + highlight.pageLabel : highlight.pageLabel) }
        return "p. \(highlight.pageLabel)"
    }
}
