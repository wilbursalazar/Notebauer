import SwiftUI
import AppKit
import PDFKit

extension ContentView {
    // MARK: Card-type controls

    var ribbonEditor: EditorState { besidePanes.focused.flatMap { sideEditors[$0] } ?? (isExposition ? manuscriptEditor : editor) }
    var ribbonURL: URL? { focusedSideCard?.url ?? (isExposition ? manuscript.file : fileURL) }
    var ribbonText: String {
        get { focusedSideCard.map(sideContent) ?? (isExposition ? manuscript.text : text) }
        nonmutating set {
            if let card = focusedSideCard { setSideContent(newValue, id: card.id) }
            else if isExposition { manuscript.edit(newValue) } else { text = newValue }
        }
    }
    var ribbonMode: NotebauerMode {
        focusedSideCard.map { NotebauerMode.infer(url: $0.url, root: vaultRoot, text: sideContent($0)) } ?? notebauerMode
    }
    var showsCardControls: Bool { focusedSideCard != nil || (cardMode == "markdown" && !showDebate) }

    var ribbonWritable: Bool { focusedSideCard.flatMap(sharedMode).map { $0 == "markdown" } ?? true }

    var sharedRibbon: some View {
        VStack(alignment: .leading, spacing: 0) {
            // The chips follow the card's text; only they redraw when typing pauses.
            DraftObserving(typing: draftText.typing) {
                VStack(alignment: .leading, spacing: 5) {
                    cardTypeControls
                    indexCardKeywords
                }
            }.controlSize(.small).padding(.horizontal, 14 * chromeScale).padding(.vertical, 7 * chromeScale)
        }.disabled(!ribbonWritable)
    }

    func changeRibbonMode(_ mode: NotebauerMode, parentID: String? = nil) {
        guard mode != ribbonMode else { return }
        if let side = focusedSideCard { relocateCurrentCard(to: mode, parentID: parentID, sideID: side.id) }
        else if parentID != nil { promote(to: mode, parentID: parentID) }
        else { changeMode(mode) }
    }

    @ViewBuilder var cardTypeControls: some View {
        if showsCardControls {
            // One row when it fits; the type's own controls wrap below only in a narrow window.
            // Only the layout that fits is built (see FirstFitting): building every candidate
            // made opening a card take up to 0.6 s.
            let sources = FootnoteSources.parse(ribbonText)
            let key = "\(ribbonMode)|\(isExposition)|\(chromeScale)|\(sources.map(\.label).joined(separator: ","))"
            FirstFitting(count: 4, key: key) { layout in
                switch layout {
                // Sources sit on the same line, apart from the card types; in a narrower window, below.
                case 0: HStack(spacing: 8) { modePicker(labels: true); modeSpecificControls(labels: true); sourceChips.fixedSize(); Spacer(minLength: 4); artifactsMenu }
                case 1: VStack(alignment: .leading, spacing: 5) {
                    HStack(spacing: 8) { modePicker(labels: true); modeSpecificControls(labels: true); Spacer(minLength: 4); artifactsMenu }
                    sourceChips
                }
                case 2: VStack(alignment: .leading, spacing: 5) {
                    HStack(spacing: 6) { modePicker(labels: true); modeSpecificControls(labels: false); Spacer(minLength: 4); artifactsMenu }
                    sourceChips
                }
                default:
                    VStack(alignment: .leading, spacing: 8) {
                        FirstFitting(count: 2, key: key) { compact in
                            if compact == 0 { HStack(spacing: 8) { modePicker(labels: true); Spacer(minLength: 4); artifactsMenu } }
                            else { HStack(spacing: 6) { modePicker(labels: false); Spacer(minLength: 2); artifactsMenu } }
                        }
                        FirstFitting(count: 2, key: key) { compact in
                            if compact == 0 { HStack(spacing: 8) { modeSpecificControls(labels: true); Spacer(minLength: 0) } }
                            else { HStack(spacing: 6) { modeSpecificControls(labels: false); Spacer(minLength: 0) } }
                        }
                    }
                }
            }
        } else {
            HStack(spacing: 8) {
                Label(cardMode == "habits" ? "Habit Tracker" : cardMode == "todos" ? "To-Do List" : cardMode == "outline" ? "Outline" : "Debate",
                      systemImage: cardMode == "habits" ? "checkmark.circle" : cardMode == "todos" ? "checklist" : cardMode == "outline" ? "list.bullet.indent" : "bubble.left.and.bubble.right")
                    .font(.system(size: 12 * chromeScale, weight: .semibold))
                Button { backToCards() } label: { Label("Back to Cards", systemImage: "chevron.left") }
                Spacer(minLength: 4)
                artifactsMenu
            }
        }
    }

    func backToCards() {
        if cardMode == "markdown" { showDebate = false } else { switchMode(to: "markdown"); if cardMode == "markdown" { showDebate = false } }
    }

    /// Card types with icons, so each kind is recognizable at a glance.
    func modePicker(labels: Bool) -> some View {
        let accent = AppearancePreference.accent(for: storedAppearance) ?? AppearancePreference.notebauerPurple
        return HStack(spacing: 0) {
            ForEach(NotebauerMode.creatable) { mode in
                let selected = !isExposition && mode == ribbonMode
                // On a card: its type. In Exposition: back to your cards.
                Button { if isExposition { if leaveExposition() { backToCards() } } else { changeRibbonMode(mode) } } label: {
                    HStack(spacing: 4) {
                        Image(systemName: mode.systemImage).font(.system(size: 11 * chromeScale, weight: .semibold))
                        if labels { Text(mode.title).font(.system(size: 12 * chromeScale, weight: selected ? .semibold : .regular)) }
                    }
                    .foregroundColor(selected ? .white : .primary)
                    .padding(.horizontal, (labels ? 9 : 7) * chromeScale).padding(.vertical, 4 * chromeScale)
                    .background(selected ? accent : Color.clear, in: RoundedRectangle(cornerRadius: 6))
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain).help(isExposition ? "Back to your cards" : "\(mode.title): \(mode.summary)")
                .accessibilityLabel(mode.title).accessibilityAddTraits(selected ? .isSelected : [])
            }
            // Exposition, the writing workspace, beside the card types.
            Rectangle().fill(Color.secondary.opacity(0.25)).frame(width: 1, height: 14 * chromeScale).padding(.horizontal, 3)
            Button { if !isExposition { besidePanes.focus(nil); _ = enterExposition() } } label: {
                HStack(spacing: 4) {
                    Image(systemName: "doc.text").font(.system(size: 11 * chromeScale, weight: .semibold))
                    if labels { Text("Exposition").font(.system(size: 12 * chromeScale, weight: isExposition ? .semibold : .regular)) }
                }
                .foregroundColor(isExposition ? .white : .primary)
                .padding(.horizontal, (labels ? 9 : 7) * chromeScale).padding(.vertical, 4 * chromeScale)
                .background(isExposition ? accent : Color.clear, in: RoundedRectangle(cornerRadius: 6))
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain).help("Exposition: write a manuscript from your cards")
            .accessibilityLabel("Exposition").accessibilityAddTraits(isExposition ? .isSelected : [])
        }
        .padding(2)
        .background(Color.secondary.opacity(0.12), in: RoundedRectangle(cornerRadius: 8))
        .fixedSize()
    }

    /// The card's colour label: a dot that opens the six colours.
    var colorMenu: some View {
        let current = CardLabel.of(ribbonText)
        return Menu {
            ForEach(CardLabel.allCases) { label in
                Button { setRibbonColor(label) } label: {
                    Label(label.rawValue.capitalized, systemImage: current == label ? "checkmark.circle.fill" : "circle.fill")
                }
                .tint(label.color)
            }
            Divider()
            Button("No Colour") { setRibbonColor(nil) }.disabled(current == nil)
        } label: {
            Image(systemName: current == nil ? "circle.dashed" : "circle.fill")
                .foregroundStyle(current?.color ?? .secondary)
                .font(.system(size: 12 * chromeScale))
        }
        .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize()
        .help("Colour label")
        .accessibilityLabel("Colour label: \(current?.rawValue ?? "none")")
    }

    func setRibbonColor(_ label: CardLabel?) {
        if let updated = NotebauerFrontmatter.setting("color", to: label?.rawValue, in: ribbonText) { ribbonText = updated }
    }

    @ViewBuilder func modeSpecificControls(labels: Bool) -> some View {
        colorMenu
        switch ribbonMode {
        case .zettel: researchIDRow(labels: labels)
        case .quick:
            // Like a Zettel's ID box, but a tag: type one and the tags you already use are offered.
            TagBox(allTags: library.index.tags.map(\.name), cardTags: CardSyntax.tags(in: ribbonText), labels: labels) { tag in
                if let updated = CardSyntax.settingTheme(tag, in: ribbonText) { ribbonText = updated; status = "Tagged #\(tag)." }
            }
            promoteMenu
        case .research, .bibliography: EmptyView()   // Sources are in the row below.
        }
    }

    var promoteMenu: some View {
        Menu {
            Button { changeRibbonMode(.zettel, parentID: nil) } label: { Label("Promote to Zettel (new top-level)", systemImage: "number") }
            let zettels = library.index.zettels
            if !zettels.isEmpty {
                Menu("Promote to Zettel, Branching From…") {
                    ForEach(zettels.prefix(200)) { card in
                        Button("\(card.cardID ?? "") \(card.title)") { changeRibbonMode(.zettel, parentID: card.cardID) }
                    }
                }
            }
            Button { changeRibbonMode(.research, parentID: nil) } label: { Label("Promote to Research", systemImage: "books.vertical") }
        } label: { Label("Promote", systemImage: "arrow.up.forward.circle") }
            .menuStyle(.borderlessButton).fixedSize()
            .help("Turn this Quick card into a Zettel or Research card")
    }

    /// One chip per footnote source, under the card-type row: on Research cards always, and on
    /// any other card that cites Zotero.
    @ViewBuilder var sourceChips: some View {
        if showsCardControls {
            let sources = FootnoteSources.parse(ribbonText)
            let legacy = FootnoteSources.legacy(in: ribbonText)
            if ribbonMode == .research || legacy != nil || sources.contains(where: { $0.zotero != nil }) {
                SourceChipsRow(sources: sources, alsoCited: { otherCardsCiting($0) }, onSetPage: setFootnotePage, onOpen: openFootnoteSource,
                               onJump: { ribbonEditor.reveal($0.range) }, onRemove: removeFootnote, onOpenCard: { _ = openInFocusedPane($0) },
                               onAdd: { showZotero = true }, legacy: legacy,
                               onOpenLegacy: { if let legacy { openZoteroPage(legacy.source, page: legacy.page) } },
                               onConvertLegacy: convertLegacySource)
                    .controlSize(.small)
            }
        }
    }

    /// On an index card: it's a subject in the Index, with how many cards it leads to.
    @ViewBuilder var indexCardKeywords: some View {
        if showsCardControls && IndexCardMetadata.isIndex(ribbonText) {
            let count = NotebauerIndex.entries(in: ribbonText).count
            HStack(spacing: 6) {
                Label("Index subject", systemImage: "character.book.closed").font(.system(size: 11 * chromeScale, weight: .semibold)).foregroundStyle(.secondary)
                Text(count == 0 ? "Link the cards about this subject." : "Leads to \(count) card\(count == 1 ? "" : "s"); printed links show their numbers.")
                    .font(.system(size: 11 * chromeScale)).foregroundStyle(.secondary)
                Button("Open Index") { showRegister = true }.buttonStyle(.borderless).font(.system(size: 11 * chromeScale))
                Spacer(minLength: 0)
            }
            .controlSize(.small)
        }
    }

    func otherCardsCiting(_ zotero: ZoteroSource) -> [LibraryCard] {
        let current = ribbonURL.flatMap { library.card(for: $0)?.path }
        return library.index.cards(citingZotero: zotero.key, library: zotero.library).filter { $0.path != current }
    }

    /// Applies footnote edits through the editor, so ⌘Z undoes them and the cursor stays put.
    func applyFootnoteEdits(_ edits: [FootnoteSources.Edit]) {
        guard !edits.isEmpty else { return }
        if !ribbonEditor.replace(edits, expected: ribbonText) { ribbonText = FootnoteSources.apply(edits, to: ribbonText) }
    }

    /// A page typed in a chip: rewrites that footnote. A footnote without its PDF asks Zotero for
    /// it, so the page becomes a link that opens the PDF there.
    func setFootnotePage(_ source: FootnoteSource, _ page: String) {
        guard let edit = FootnoteSources.settingPage(page, label: source.label, in: ribbonText) else { return }
        applyFootnoteEdits([edit])
        status = page.isEmpty ? "Removed the page from footnote \(source.label)." : "Footnote \(source.label): page \(page)."
        guard let zotero = source.zotero, zotero.pdf == nil, ZoteroPageOpener.firstPage(page) != nil else { return }
        let originalURL = ribbonURL, originalEditor = ribbonEditor
        Task { @MainActor in
            guard let pdf = await zoteroAttachment(for: zotero), originalURL == ribbonURL, originalEditor === ribbonEditor,
                  let link = FootnoteSources.linkingPDF(pdf, label: source.label, key: zotero.key, in: ribbonText) else { return }
            applyFootnoteEdits([link])
        }
    }

    /// The book button: opens the cited page in Zotero's reader, or shows the item.
    func openFootnoteSource(_ source: FootnoteSource) {
        guard var zotero = source.zotero else { return }
        guard zotero.pdf == nil, let page = source.page, ZoteroPageOpener.firstPage(page) != nil else {
            openZoteroPage(zotero, page: source.page); return
        }
        let originalURL = ribbonURL, originalEditor = ribbonEditor
        Task { @MainActor in
            if let pdf = await zoteroAttachment(for: zotero) {
                zotero.pdf = pdf
                if originalURL == ribbonURL, originalEditor === ribbonEditor, let link = FootnoteSources.linkingPDF(pdf, label: source.label, key: zotero.key, in: ribbonText) { applyFootnoteEdits([link]) }
            }
            openZoteroPage(zotero, page: page)
        }
    }

    /// The item's PDF (or EPUB) attachment key, from the running Zotero.
    func zoteroAttachment(for zotero: ZoteroSource) async -> String? { await ZoteroService().attachment(for: zotero, timeout: 4) }

    /// An older Research card's Source line → a footnote on its quotation (one undoable edit).
    func convertLegacySource() {
        guard let converted = FootnoteSources.convertingLegacy(ribbonText) else { return }
        applyFootnoteEdits([(NSRange(location: 0, length: (ribbonText as NSString).length), converted.text)])
        if ribbonText == converted.text { ribbonEditor.reveal(converted.marker) }
        status = "The source is now footnote \((converted.text as NSString).substring(with: converted.marker).dropFirst(2).dropLast())."
    }

    func removeFootnote(_ source: FootnoteSource) {
        applyFootnoteEdits(FootnoteSources.removing(label: source.label, in: ribbonText))
        status = "Removed footnote \(source.label)."
    }

    func printBibliography(_ entries: [String]) {
        let pages = FootnoteBibliography.printCards(entries)
        guard !pages.isEmpty else { return }
        let cards = pages.map { NotebauerTypesetter.prepare($0, cardURL: nil, links: false) }
        let layout = TypesetLayout.card(portrait: portrait, fontSize: fontSize, dotGrid: dotGrid)
        guard NotebauerTypesetter.isAvailable(engine), case .success(let data) = NotebauerTypesetter.render(cards, layout: layout, engine: engine, color: PrintColor.stored(printMode)) else {
            status = "Could not typeset the bibliography."; return
        }
        if runPrint(data) { status = "Sent \(pages.count) bibliography card\(pages.count == 1 ? "" : "s") to the printer." }
    }

    /// A Zotero source as a footnote: [^n] at the cursor, the citation at the bottom of the card.
    /// Both go through the text view, so one ⌘Z removes them.
    func insertFootnoteCitation(_ pick: ZoteroPick) {
        let label = ZoteroFootnote.nextLabel(in: ribbonText)
        let citation = ZoteroFootnote.citation(pick.source, page: pick.location)
        if UserDefaults.standard.bool(forKey: "kasterSourceLine") {
            let newline = MarkdownSource.lines(in: ribbonText).newline
            let suffix = (ribbonText.hasSuffix(newline) ? newline : newline + newline) + "Source: " + citation + newline
            applyFootnoteEdits([(NSRange(location: (ribbonText as NSString).length, length: 0), suffix)])
            status = "Source added."
            return
        }
        guard let view = ribbonEditor.view, view.string == ribbonText else {
            ribbonText = ZoteroFootnote.inserting(pick.source, page: pick.location, into: ribbonText, at: (ribbonText as NSString).length).text
            status = "Footnote \(label) added."; return
        }
        view.undoManager?.beginUndoGrouping()
        // The marker goes right after the cursor or the selected text; nothing is replaced.
        let caret = view.selectedRange()
        view.insertText("[^\(label)]", replacementRange: NSRange(location: NSMaxRange(caret), length: 0))
        let afterMarker = view.selectedRange()
        let appendix = ZoteroFootnote.appendix(label: label, citation: citation, to: view.string)
        view.insertText(appendix, replacementRange: NSRange(location: (view.string as NSString).length, length: 0))
        view.undoManager?.endUndoGrouping()
        view.setSelectedRange(afterMarker)
        view.scrollRangeToVisible(afterMarker)
        view.window?.makeFirstResponder(view)
        status = "Footnote \(label): " + pick.source.cite.replacingOccurrences(of: "*", with: "") + (pick.location.isEmpty ? "" : ", \(pick.location)")
    }

    func openZoteroPage(_ zotero: ZoteroSource, page: String?) {
        guard let url = ZoteroPageOpener.url(for: zotero, page: page, pdfFile: ZoteroPageOpener.localFile(for: zotero)) else { return }
        if !NSWorkspace.shared.open(url) { status = "Could not open Zotero." }
    }

    var artifactsMenu: some View {
        Menu {
            ForEach(NotebauerArtifact.allCases) { artifact in
                Button { if !isExposition || leaveExposition() { besidePanes.focus(nil); openArtifact(artifact) } } label: {
                    Label(artifact.title, systemImage: artifact.systemImage)
                }
            }
        } label: { Label("Workspaces", systemImage: "square.grid.2x2") }
            .menuStyle(.borderlessButton).fixedSize()
            .help("Choose a workspace")
    }

    func artifactFoldersForMigration(root: URL) -> [NotebauerArtifact: URL] {
        var result: [NotebauerArtifact: URL] = [:]
        for artifact in NotebauerArtifact.allCases {
            let stored = artifactFolderPath(artifact)
            result[artifact] = stored.isEmpty ? NotebauerArtifact.defaultFolder(artifact, in: root) : URL(fileURLWithPath: stored, isDirectory: true)
        }
        return result
    }

    func clearAfterMigration(_ moved: [URL: URL]) {
        for artifact in NotebauerArtifact.allCases where artifactFolderPath(artifact).isEmpty {
            if let root = vaultRoot, let folder = artifactFoldersForMigration(root: root)[artifact], FileManager.default.fileExists(atPath: folder.path) {
                switch artifact {
                case .habits: habitsFolder = folder.path
                case .todos: todosFolder = folder.path
                case .debates: debatesFolder = folder.path
                }
            }
        }
        if let current = fileURL, let destination = moved[current.standardizedFileURL] {
            if let content = try? String(contentsOf: destination, encoding: .utf8) { adoptMovedCurrentCard(from: current, to: destination, content: content) }
        }
        openTabs = openTabs.map { moved[$0.standardizedFileURL] ?? $0 }
        sidebarRefreshToken = UUID()
        status = "Organized \(moved.count) cards into Notebauer folders."
    }
}


/// A small box for a card's tag. Shows the card's tags; type to add one, with the vault's
/// existing tags suggested as you type (↑↓ to choose, Return to add, Esc to close).
struct TagBox: View {
    let allTags: [String]
    let cardTags: [String]
    var labels = true
    let add: (String) -> Void
    @State private var text = ""
    @State private var highlighted = 0
    @FocusState private var focused: Bool

    private var suggestions: [String] {
        let query = text.trimmingCharacters(in: .whitespaces).trimmingCharacters(in: CharacterSet(charactersIn: "#"))
        let taken = Set(cardTags.map { $0.lowercased() })
        let pool = allTags.filter { !taken.contains($0.lowercased()) }
        guard !query.isEmpty else { return Array(pool.prefix(8)) }
        let starts = pool.filter { $0.lowercased().hasPrefix(query.lowercased()) }
        let contains = pool.filter { !$0.lowercased().hasPrefix(query.lowercased()) && $0.localizedCaseInsensitiveContains(query) }
        return Array((starts + contains).prefix(8))
    }

    var body: some View {
        HStack(spacing: 5) {
            if labels {
                ForEach(cardTags.prefix(3), id: \.self) { tag in
                    Text("#" + tag).font(.system(size: 11, weight: .medium)).foregroundStyle(Color.accentColor).lineLimit(1)
                }
                if cardTags.count > 3 { Text("+\(cardTags.count - 3)").font(.system(size: 11)).foregroundStyle(.secondary) }
            }
            TextField(cardTags.isEmpty ? "#tag" : "Add tag", text: $text)
                .textFieldStyle(.roundedBorder).frame(width: labels ? 110 : 80)
                .focused($focused)
                .onSubmit { commit(suggestions.indices.contains(highlighted) && !text.isEmpty ? suggestions[highlighted] : text) }
                .onChange(of: text) { _ in highlighted = 0 }
                .onExitCommand { text = ""; focused = false }
                .background(TagBoxKeys(active: focused && !suggestions.isEmpty, move: { step in
                    let count = suggestions.count
                    guard count > 0 else { return }
                    highlighted = (highlighted + step + count) % count
                }))
                .popover(isPresented: Binding(get: { focused && !suggestions.isEmpty }, set: { if !$0 { focused = false } }), arrowEdge: .bottom) {
                    VStack(alignment: .leading, spacing: 0) {
                        ForEach(Array(suggestions.enumerated()), id: \.element) { index, tag in
                            Button { commit(tag) } label: {
                                Text("#" + tag).frame(maxWidth: .infinity, alignment: .leading)
                                    .padding(.horizontal, 10).padding(.vertical, 4)
                                    .background(index == highlighted ? Color.accentColor.opacity(0.2) : .clear)
                                    .contentShape(Rectangle())
                            }.buttonStyle(.plain)
                        }
                    }
                    .padding(.vertical, 4).frame(minWidth: 160)
                }
                .help("Tag this card: type a tag (existing ones are suggested) and press Return")
                .accessibilityLabel("Add a tag")
        }
    }

    private func commit(_ raw: String) {
        let tag = raw.trimmingCharacters(in: .whitespaces).trimmingCharacters(in: CharacterSet(charactersIn: "#"))
            .replacingOccurrences(of: " ", with: "-")
        guard !tag.isEmpty, tag.first?.isLetter == true else { return }
        add(tag)
        text = ""
    }
}

/// ↑ and ↓ move through the tag suggestions while the box has the keyboard.
private struct TagBoxKeys: NSViewRepresentable {
    let active: Bool
    let move: (Int) -> Void
    func makeNSView(context: Context) -> Area { Area() }
    func updateNSView(_ view: Area, context: Context) { view.active = active; view.move = move }
    static func dismantleNSView(_ view: Area, coordinator: ()) { view.stop() }
    final class Area: NSView {
        var active = false
        var move: ((Int) -> Void)?
        private var monitor: Any?
        override func hitTest(_ point: NSPoint) -> NSView? { nil }
        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            stop()
            guard window != nil else { return }
            monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
                guard let self, self.active, event.window === self.window else { return event }
                switch event.keyCode {
                case 125: self.move?(1); return nil    // ↓
                case 126: self.move?(-1); return nil   // ↑
                default: return event
                }
            }
        }
        func stop() { if let monitor { NSEvent.removeMonitor(monitor); self.monitor = nil } }
    }
}
