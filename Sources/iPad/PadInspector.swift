import SwiftUI

/// Beside the card, as on the Mac: the typeset preview, the cards that link here, and the
/// card's details (type, ID, orientation, colour, tags, dates).
struct PadInspector: View {
    @ObservedObject var session: PadCardSession
    @ObservedObject var workspace: PadWorkspace
    @ObservedObject var library: LibraryStore
    @AppStorage("kasterInspectorTab") private var storedTab = "preview"
    @AppStorage("fontSize") private var fontSize = 9.0
    @State private var moving: NotebauerMode?

    var body: some View {
        let backlinks = library.backlinks(for: session.url)
        VStack(spacing: 0) {
            Picker("Show", selection: $storedTab) {
                Text("Preview").tag("preview")
                Text("Backlinks (\(backlinks.count))").tag("backlinks")
                Text("Info").tag("info")
            }
            .pickerStyle(.segmented).labelsHidden()
            .padding(.horizontal, 12).padding(.vertical, 8)
            Divider()
            switch storedTab {
            case "backlinks": linksList(backlinks, empty: "No cards link here yet.")
            case "info": info(backlinks: backlinks.count)
            default: preview
            }
        }
        .background(Color(uiColor: .secondarySystemBackground))
        .confirmationDialog(moving.map { "Make this a \($0.title) card?" } ?? "", isPresented: Binding(get: { moving != nil }, set: { if !$0 { moving = nil } }),
                            titleVisibility: .visible, presenting: moving) { mode in
            Button("Move") { workspace.relocate(session, to: mode) }
        } message: { mode in
            if let plan = workspace.relocationPreview(session, to: mode) {
                Text("It moves to \(mode.folder)/\(plan.target.lastPathComponent)" + (mode == .zettel && session.cardID == nil ? " with ID \(plan.id ?? "")" : "") + ". Links to it are updated.")
            }
        }
    }

    private var preview: some View {
        ZStack {
            if let pdf = session.pdf { CardPagesPreview(data: pdf) }
            else if !session.previewError.isEmpty { Text(session.previewError).font(.footnote).foregroundStyle(.secondary).padding() }
            else { ProgressView() }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func linksList(_ cards: [LibraryCard], empty: String) -> some View {
        List(cards) { card in
            Button { workspace.openPath = card.path } label: {
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 6) {
                        if let id = card.cardID { Text(id).monospacedDigit().foregroundStyle(.secondary) }
                        Text(card.title).fontWeight(.medium)
                    }
                    if let line = context(in: card) { Text(line).font(.caption).foregroundStyle(.secondary).lineLimit(2) }
                }
            }
            .contextMenu {
                Button { workspace.besidePath = card.path } label: { Label("Open Beside", systemImage: "rectangle.split.2x1") }
            }
        }
        .listStyle(.plain)
        .overlay { if cards.isEmpty { Text(empty).foregroundStyle(.secondary) } }
    }

    /// The line in `card` that links to this one.
    private func context(in card: LibraryCard) -> String? {
        guard let target = library.card(for: session.url) else { return nil }
        let names = [target.title, target.path, (target.path as NSString).lastPathComponent].map { $0.lowercased() }
        for line in card.content.components(separatedBy: .newlines) where line.contains("[[") {
            let lower = line.lowercased()
            if names.contains(where: { lower.contains("[[" + $0) }) { return PadCardRow.readableLinks(line.trimmingCharacters(in: .whitespaces)) }
        }
        return nil
    }

    private func info(backlinks: Int) -> some View {
        let mode = session.mode
        let card = library.card(for: session.url)
        let tags = CardSyntax.tags(in: session.text)
        return Form {
            Section("Card") {
                LabeledContent("Type", value: mode.title)
                if let id = session.cardID { LabeledContent("ID", value: id) }
                LabeledContent("Words", value: "\(NotebauerText.wordCount(session.text))")
                LabeledContent("Links here", value: "\(backlinks)")
                if let card { LabeledContent("Links out", value: "\(library.outgoing(for: card.url).count)") }
            }
            Section("Make it another type") {
                ForEach(NotebauerMode.creatable.filter { $0 != mode }, id: \.self) { other in
                    Button { moving = other } label: { Label("\(other.title) card", systemImage: other.padSymbol) }
                }
            }
            Section("Printing") {
                Picker("Orientation", selection: Binding(get: { session.portrait }, set: { session.setField("orientation", to: $0 ? "portrait" : "landscape") })) {
                    Text("Landscape · 5 × 3").tag(false)
                    Text("Portrait · 3 × 5").tag(true)
                }
                Stepper("Text size: \(Int(fontSize)) pt", value: $fontSize, in: 6...24, step: 1)
                    .onChange(of: fontSize) { _, _ in session.render() }
            }
            Section("Colour") {
                HStack(spacing: 14) {
                    let current = CardLabel.of(session.text)
                    ForEach(CardLabel.allCases) { label in
                        Button { session.setField("color", to: current == label ? nil : label.rawValue) } label: {
                            Circle().fill(label.color).frame(width: 26, height: 26)
                                .overlay { if current == label { Image(systemName: "checkmark").font(.caption.bold()).foregroundStyle(.white) } }
                        }
                        .buttonStyle(.plain).accessibilityLabel(label.title)
                    }
                }
            }
            if !tags.isEmpty {
                Section("Tags") {
                    ForEach(tags, id: \.self) { tag in
                        Button("#" + tag) { workspace.place = .tag(tag) }
                    }
                }
            }
            Section("File") {
                LabeledContent("Folder", value: (session.path.map { ($0 as NSString).deletingLastPathComponent } ?? "").isEmpty ? "Notes folder" : (session.path! as NSString).deletingLastPathComponent)
                if let modified = card.flatMap({ library.modified[$0.path] }) { LabeledContent("Modified", value: NotebauerDates.full(modified)) }
                if let created = card.flatMap({ library.created[$0.path] }) { LabeledContent("Created", value: NotebauerDates.full(created)) }
            }
        }
    }
}

/// Insert or edit a diagram (flowchart, timeline, Cartesian plane, Venn) with a printed preview.
struct PadDiagramSheet: View {
    @State var diagram: CardDiagram
    /// The diagram block being edited, if the cursor was in one.
    let replacing: NSRange?
    let insert: (String, NSRange?) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var pdf: Data?
    @AppStorage("portrait") private var portrait = false

    var body: some View {
        NavigationStack {
            Form {
                Picker("Diagram", selection: Binding(get: { diagram.kind }, set: { diagram = CardDiagram($0) })) {
                    ForEach(CardDiagram.Kind.allCases, id: \.self) { Text($0.rawValue).tag($0) }
                }
                Section {
                    ForEach(diagram.values.indices, id: \.self) { i in
                        if diagram.labels.indices.contains(i) {
                            TextField(diagram.labels[i], text: Binding(get: { diagram.values.indices.contains(i) ? diagram.values[i] : "" },
                                                                       set: { if diagram.values.indices.contains(i) { diagram.values[i] = $0 } }), axis: .vertical)
                        }
                    }
                    if diagram.kind == .flowchart || diagram.kind == .timeline {
                        HStack {
                            Button("Add") { diagram.values.append("") }
                            Spacer()
                            Button("Remove Last", role: .destructive) { diagram.values.removeLast() }.disabled(diagram.values.count < 2)
                        }.buttonStyle(.borderless)
                    }
                }
                Section("Printed") {
                    if let pdf { CardPagesPreview(data: pdf).frame(height: 260) } else { ProgressView().frame(maxWidth: .infinity) }
                }
            }
            .navigationTitle(replacing == nil ? "Insert Diagram" : "Edit Diagram").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button(replacing == nil ? "Insert" : "Update") { insert(diagram.markdown, replacing); dismiss() } }
            }
            .task(id: diagram) {
                try? await Task.sleep(for: .milliseconds(250))
                let source = "# \n\n" + diagram.markdown, layout = TypesetLayout.card(portrait: portrait, fontSize: 9, dotGrid: false)
                let result = await Task.detached { NotebauerTypesetter.render([NotebauerTypesetter.prepare(source, links: false)], layout: layout, engine: .typst) }.value
                if case .success(let data) = result { pdf = data }
            }
        }
    }
}
