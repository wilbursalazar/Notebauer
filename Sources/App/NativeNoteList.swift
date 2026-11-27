import SwiftUI
import AppKit

// MARK: The card list, native (AppKit), as in Bear

/// One row of the card list. Built only for rows on screen.
struct NoteRow {
    enum Kind { case draft, card, header, pdf, folder }
    let kind: Kind
    var title: String
    var preview: String = ""
    var meta: String = ""
    var symbol: String? = nil
    var favorite = false
    var url: URL? = nil
    /// The card's colour label (a thin bar along the top).
    var color: CardLabel? = nil
}

/// Six unnamed colour labels a card can carry (saved as `color:` in its metadata, never printed).
enum CardLabel: String, CaseIterable, Identifiable {
    case red, orange, yellow, green, blue, purple
    var id: String { rawValue }
    var ns: NSColor {
        switch self {
        case .red: return .systemRed
        case .orange: return .systemOrange
        case .yellow: return .systemYellow
        case .green: return .systemGreen
        case .blue: return .systemBlue
        case .purple: return .systemPurple
        }
    }
    var color: Color { Color(nsColor: ns) }
    static func of(_ text: String) -> CardLabel? { KasterFrontmatter.value("color", in: text).flatMap { CardLabel(rawValue: $0.lowercased()) } }
}

/// Highlights in the lists use your accent colour (your own, else the theme's, else the Mac's).
enum KasterAccent {
    static var ns: NSColor {
        AppearancePreference.customAccentNSColor()
            ?? AppearancePreference.palette(for: UserDefaults.standard.string(forKey: "cardifyAppearance") ?? "")?.nsAccent
            ?? .controlAccentColor
    }
}

/// A row that lights up under the pointer.
class HoverRowView: NSTableRowView {
    var hovering = false { didSet { if hovering != oldValue { needsDisplay = true } } }
    private var area: NSTrackingArea?
    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let area { removeTrackingArea(area) }
        let next = NSTrackingArea(rect: bounds, options: [.mouseEnteredAndExited, .activeInActiveApp, .inVisibleRect], owner: self)
        addTrackingArea(next); area = next
    }
    override func mouseEntered(with event: NSEvent) { hovering = true }
    override func mouseExited(with event: NSEvent) { hovering = false }
    override func prepareForReuse() { super.prepareForReuse(); hovering = false }
    func drawHover(in rect: NSRect) {
        guard hovering, !isSelected else { return }
        KasterAccent.ns.withAlphaComponent(0.08).setFill()
        NSBezierPath(roundedRect: rect, xRadius: 7, yRadius: 7).fill()
    }
}

/// A right-click menu, described in SwiftUI terms and built as an NSMenu.
indirect enum MenuEntry {
    case item(String, String?, enabled: Bool = true, action: () -> Void)
    case submenu(String, String?, [MenuEntry])
    case separator

    static func menu(_ entries: [MenuEntry]) -> NSMenu {
        let menu = NSMenu()
        menu.autoenablesItems = false
        for entry in entries {
            switch entry {
            case .separator:
                menu.addItem(.separator())
            case .item(let title, let symbol, let enabled, let action):
                let item = ClosureMenuItem(title: title, action: action)
                item.isEnabled = enabled
                if let symbol { item.image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil) }
                menu.addItem(item)
            case .submenu(let title, let symbol, let children):
                let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
                if let symbol { item.image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil) }
                item.submenu = Self.menu(children)
                menu.addItem(item)
            }
        }
        return menu
    }
}

final class ClosureMenuItem: NSMenuItem {
    private let handler: () -> Void
    init(title: String, action handler: @escaping () -> Void) {
        self.handler = handler
        super.init(title: title, action: #selector(fire), keyEquivalent: "")
        target = self
    }
    required init(coder: NSCoder) { fatalError("init(coder:) is not used") }
    @objc private func fire() { handler() }
}

/// The card list as an AppKit table: native scrolling, row reuse and selection. Click a card to
/// open it (arrow keys move through the list, opening each); ⌘- or Shift-click to select several
/// for printing; drag to reorder or onto a folder or the text; drop files from Finder; right-click
/// for the card's menu.
struct NativeNoteList: NSViewRepresentable {
    /// Row identities (card paths, "draft", "pdf:…", "header:…"), in order.
    let ids: [String]
    /// Changes whenever a visible row's content may have changed (titles, favourites, dates…).
    let version: String
    let row: (Int) -> NoteRow
    let currentID: String?
    let printSelection: Set<String>
    var scale: CGFloat = 1
    let onActivate: (String) -> Void
    let onPrintSelection: (Set<String>) -> Void
    let menu: (String?) -> [MenuEntry]
    let onDrop: ([URL], String?) -> Bool
    /// Rows that take a drop onto them (folders); the drop target then arrives as "into:" + id.
    var dropsInto: (String) -> Bool = { _ in false }
    /// Back to the folder above (⌘↑ or a two-finger swipe right), when there is one.
    var onBack: (() -> Void)? = nil

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeNSView(context: Context) -> NSScrollView {
        let table = NoteTableView()
        table.style = .plain
        table.headerView = nil
        table.backgroundColor = .clear
        table.intercellSpacing = .zero
        table.selectionHighlightStyle = .regular
        table.allowsMultipleSelection = true
        table.allowsEmptySelection = true
        table.usesAutomaticRowHeights = false
        table.focusRingType = .none
        let column = NSTableColumn(identifier: .init("card"))
        column.resizingMask = .autoresizingMask
        table.addTableColumn(column)
        table.columnAutoresizingStyle = .uniformColumnAutoresizingStyle
        table.dataSource = context.coordinator
        table.delegate = context.coordinator
        table.registerForDraggedTypes([.fileURL])
        table.setDraggingSourceOperationMask([.move, .copy, .link], forLocal: true)
        table.setDraggingSourceOperationMask([.copy, .link], forLocal: false)
        table.draggingDestinationFeedbackStyle = .gap
        let menu = NSMenu()
        menu.delegate = context.coordinator
        table.menu = menu
        let scroll = NSScrollView()
        scroll.documentView = table
        scroll.hasVerticalScroller = true
        scroll.autohidesScrollers = true
        scroll.scrollerStyle = .overlay
        scroll.drawsBackground = false
        scroll.automaticallyAdjustsContentInsets = false
        scroll.contentInsets = NSEdgeInsets(top: 4, left: 0, bottom: 8, right: 0)
        context.coordinator.table = table
        context.coordinator.apply(self, force: true)
        return scroll
    }

    func updateNSView(_ scroll: NSScrollView, context: Context) {
        context.coordinator.apply(self, force: false)
    }

    @MainActor final class Coordinator: NSObject, NSTableViewDataSource, NSTableViewDelegate, NSMenuDelegate {
        var parent: NativeNoteList
        weak var table: NSTableView?
        private var ids: [String] = []
        private var version = ""
        private var programmatic = false
        private var shownCurrent: String?
        init(_ parent: NativeNoteList) { self.parent = parent }

        private var theme = UserDefaults.standard.string(forKey: "cardifyAppearance") ?? ""
        func apply(_ next: NativeNoteList, force: Bool) {
            parent = next
            guard let table else { return }
            (table as? NoteTableView)?.onBack = next.onBack
            let height = (next.scale * 90).rounded()
            if table.rowHeight != height { table.rowHeight = height }
            // Rows take the theme's text colour when drawn: a new theme redraws them.
            let current = UserDefaults.standard.string(forKey: "cardifyAppearance") ?? ""
            let recolour = current != theme
            theme = current
            if force || recolour || next.ids != ids {
                ids = next.ids
                version = next.version
                table.reloadData()
            } else if next.version != version {
                version = next.version
                // Only the rows on screen are asked for again.
                let visible = table.rows(in: table.visibleRect)
                if visible.length > 0 {
                    table.reloadData(forRowIndexes: IndexSet(integersIn: visible.location..<NSMaxRange(visible)), columnIndexes: [0])
                }
            }
            syncSelection(scrollToCurrent: next.currentID != shownCurrent)
            shownCurrent = next.currentID
        }

        /// Selection shows the open card, or the cards chosen for printing.
        private func syncSelection(scrollToCurrent: Bool) {
            guard let table else { return }
            var wanted = IndexSet()
            if parent.printSelection.count > 1 {
                for (i, id) in ids.enumerated() where parent.printSelection.contains(id) { wanted.insert(i) }
            } else if let current = parent.currentID, let i = ids.firstIndex(of: current) {
                wanted.insert(i)
            }
            if table.selectedRowIndexes != wanted {
                programmatic = true
                table.selectRowIndexes(wanted, byExtendingSelection: false)
                programmatic = false
            }
            if scrollToCurrent, let current = parent.currentID, let i = ids.firstIndex(of: current) {
                NSAnimationContext.runAnimationGroup { context in
                    context.allowsImplicitAnimation = true
                    context.duration = 0.18
                    table.scrollRowToVisible(i)
                }
            }
        }

        // MARK: Data

        func numberOfRows(in tableView: NSTableView) -> Int { ids.count }

        func tableView(_ tableView: NSTableView, viewFor tableColumn: NSTableColumn?, row: Int) -> NSView? {
            guard row < ids.count else { return nil }
            let model = parent.row(row)
            if model.kind == .header {
                let header = tableView.makeView(withIdentifier: .init("header"), owner: nil) as? NoteHeaderCell ?? NoteHeaderCell()
                header.identifier = .init("header")
                header.label.stringValue = model.title.uppercased()
                return header
            }
            let cell = tableView.makeView(withIdentifier: .init("note"), owner: nil) as? NoteRowCell ?? NoteRowCell()
            cell.identifier = .init("note")
            cell.show(model, scale: parent.scale)
            return cell
        }

        func tableView(_ tableView: NSTableView, rowViewForRow row: Int) -> NSTableRowView? {
            let view = tableView.makeView(withIdentifier: .init("rowView"), owner: nil) as? NoteTableRowView ?? NoteTableRowView()
            view.identifier = .init("rowView")
            view.isHeader = row < ids.count && ids[row].hasPrefix("header:")
            return view
        }

        func tableView(_ tableView: NSTableView, isGroupRow row: Int) -> Bool { false }

        func tableView(_ tableView: NSTableView, heightOfRow row: Int) -> CGFloat {
            guard row < ids.count else { return tableView.rowHeight }
            let id = ids[row]
            if id.hasPrefix("header:") { return (parent.scale * 30).rounded() }
            // Books, PDFs and the unsaved draft have no preview: a compact row.
            if id.hasPrefix("pdf:") || id.hasPrefix("mfolder:") || id == "draft" { return (parent.scale * 52).rounded() }
            return tableView.rowHeight
        }

        func tableView(_ tableView: NSTableView, shouldSelectRow row: Int) -> Bool {
            !(row < ids.count && ids[row].hasPrefix("header:"))
        }

        // MARK: Choosing

        func tableViewSelectionDidChange(_ notification: Notification) {
            guard !programmatic, let table else { return }
            let chosen = table.selectedRowIndexes.compactMap { $0 < ids.count ? ids[$0] : nil }
            if chosen.count == 1, let id = chosen.first {
                parent.onPrintSelection([])
                parent.onActivate(id)
            } else if chosen.count > 1 {
                parent.onPrintSelection(Set(chosen.filter { !$0.hasPrefix("pdf:") && $0 != "draft" }))
            }
        }

        // MARK: Right-click

        func menuNeedsUpdate(_ menu: NSMenu) {
            menu.removeAllItems()
            guard let table else { return }
            let row = table.clickedRow
            let id = row >= 0 && row < ids.count ? ids[row] : nil
            for item in MenuEntry.menu(parent.menu(id)).items { item.menu?.removeItem(item); menu.addItem(item) }
        }

        // MARK: Drag and drop

        func tableView(_ tableView: NSTableView, pasteboardWriterForRow row: Int) -> NSPasteboardWriting? {
            guard row < ids.count, let url = parent.row(row).url else { return nil }
            return url as NSURL
        }

        func tableView(_ tableView: NSTableView, validateDrop info: NSDraggingInfo, proposedRow row: Int,
                       proposedDropOperation dropOperation: NSTableView.DropOperation) -> NSDragOperation {
            guard info.draggingPasteboard.canReadObject(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) else { return [] }
            // Onto a folder: into it. Dropping on a card places the dragged card just before it.
            if dropOperation == .on, row < ids.count, parent.dropsInto(ids[row]) {
                return info.draggingSource as? NSTableView === tableView ? .move : .copy
            }
            if dropOperation == .on { tableView.setDropRow(row, dropOperation: .above) }
            return info.draggingSource as? NSTableView === tableView ? .move : .copy
        }

        func tableView(_ tableView: NSTableView, acceptDrop info: NSDraggingInfo, row: Int,
                       dropOperation: NSTableView.DropOperation) -> Bool {
            let urls = info.draggingPasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL] ?? []
            guard !urls.isEmpty else { return false }
            let target = row < ids.count ? ids[row] : nil
            if dropOperation == .on, let target, parent.dropsInto(target) { return parent.onDrop(urls, "into:" + target) }
            return parent.onDrop(urls, target)
        }
    }
}

/// The table: no type-select beeps, and Return opens the selected card's text.
final class NoteTableView: NSTableView {
    override func drawGrid(inClipRect clipRect: NSRect) {}

    /// Back to the folder above, as in Finder: ⌘↑, or two fingers swiping right.
    var onBack: (() -> Void)?
    private var swipe: CGFloat = 0
    private var swiped = false
    override func keyDown(with event: NSEvent) {
        if let onBack, event.modifierFlags.intersection(.deviceIndependentFlagsMask) == .command, event.keyCode == 126 { onBack(); return }
        super.keyDown(with: event)
    }
    override func scrollWheel(with event: NSEvent) {
        guard let onBack, event.hasPreciseScrollingDeltas else { super.scrollWheel(with: event); return }
        if event.phase == .began { swipe = 0; swiped = false }
        // Mostly sideways: the fingers' own direction (natural scrolling flips the deltas).
        if abs(event.scrollingDeltaX) > abs(event.scrollingDeltaY) * 2 {
            swipe += event.isDirectionInvertedFromDevice ? event.scrollingDeltaX : -event.scrollingDeltaX
            if !swiped, swipe > 60 { swiped = true; onBack() }
            return
        }
        super.scrollWheel(with: event)
    }
}

/// A row: a soft, rounded selection in the accent colour, and a faint hairline between cards.
final class NoteTableRowView: HoverRowView {
    var isHeader = false
    override func drawSelection(in dirtyRect: NSRect) {
        guard selectionHighlightStyle != .none, !isHeader else { return }
        let rect = bounds.insetBy(dx: 8, dy: 2)
        KasterAccent.ns.withAlphaComponent(isEmphasized ? 0.24 : 0.18).setFill()
        NSBezierPath(roundedRect: rect, xRadius: 8, yRadius: 8).fill()
    }
    override func drawBackground(in dirtyRect: NSRect) {
        if !isHeader { drawHover(in: bounds.insetBy(dx: 8, dy: 2)) }
        guard !isHeader, !isSelected else { return }
        // A hairline (one screen pixel) in the theme's ink, barely there, as in Bear.
        let pixel = 1 / (window?.backingScaleFactor ?? 2)
        let line = NSRect(x: 18, y: bounds.maxY - pixel, width: bounds.width - 36, height: pixel)
        let ink = AppearancePreference.palette(for: UserDefaults.standard.string(forKey: "cardifyAppearance") ?? "")?.nsText ?? .labelColor
        ink.withAlphaComponent(0.08).setFill()
        line.fill()
    }
    override var interiorBackgroundStyle: NSView.BackgroundStyle { .normal }
}

final class NoteHeaderCell: NSTableCellView {
    let label = NSTextField(labelWithString: "")
    override init(frame: NSRect) {
        super.init(frame: frame)
        label.font = .systemFont(ofSize: 10, weight: .semibold)
        label.textColor = .secondaryLabelColor
        label.translatesAutoresizingMaskIntoConstraints = false
        addSubview(label)
        NSLayoutConstraint.activate([label.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 18),
                                     label.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -5)])
    }
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }
}

/// A card: its title, the first lines of its text, and a line of details (type, ID, date).
final class NoteRowCell: NSTableCellView {
    private let title = NSTextField(labelWithString: "")
    private let preview = NSTextField(wrappingLabelWithString: "")
    private let meta = NSTextField(labelWithString: "")
    private let symbol = NSImageView()
    private let star = NSImageView()
    /// A folder's › (it opens like a folder in Finder).
    private let chevron = NSImageView()
    /// The colour label: a thin bar along the top of the card.
    private let label = NSView()

    override init(frame: NSRect) {
        super.init(frame: frame)
        for view in [title, preview, meta, symbol, star, label, chevron] as [NSView] { view.translatesAutoresizingMaskIntoConstraints = false; addSubview(view) }
        label.wantsLayer = true
        label.layer?.cornerRadius = 1.5
        label.isHidden = true
        NSLayoutConstraint.activate([
            label.topAnchor.constraint(equalTo: topAnchor, constant: 4),
            label.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 18),
            label.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -16),
            label.heightAnchor.constraint(equalToConstant: 3),
        ])
        title.lineBreakMode = .byTruncatingTail
        title.maximumNumberOfLines = 1
        title.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        preview.lineBreakMode = .byTruncatingTail
        preview.maximumNumberOfLines = 2
        preview.cell?.truncatesLastVisibleLine = true
        preview.cell?.wraps = true
        preview.usesSingleLineMode = false
        preview.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        meta.lineBreakMode = .byTruncatingTail
        meta.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        star.image = NSImage(systemSymbolName: "star.fill", accessibilityDescription: "Favorite")
        star.contentTintColor = .controlAccentColor
        symbol.contentTintColor = .controlAccentColor
        NSLayoutConstraint.activate([
            title.topAnchor.constraint(equalTo: topAnchor, constant: 10),
            title.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 18),
            star.leadingAnchor.constraint(equalTo: title.trailingAnchor, constant: 4),
            star.centerYAnchor.constraint(equalTo: title.centerYAnchor),
            star.widthAnchor.constraint(equalToConstant: 10), star.heightAnchor.constraint(equalToConstant: 10),
            star.trailingAnchor.constraint(lessThanOrEqualTo: trailingAnchor, constant: -16),
            preview.topAnchor.constraint(equalTo: title.bottomAnchor, constant: 2),
            preview.leadingAnchor.constraint(equalTo: title.leadingAnchor),
            preview.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -16),
            symbol.leadingAnchor.constraint(equalTo: title.leadingAnchor),
            symbol.centerYAnchor.constraint(equalTo: meta.centerYAnchor),
            symbol.widthAnchor.constraint(equalToConstant: 11), symbol.heightAnchor.constraint(equalToConstant: 11),
            meta.leadingAnchor.constraint(equalTo: symbol.trailingAnchor, constant: 4),
            meta.trailingAnchor.constraint(lessThanOrEqualTo: trailingAnchor, constant: -16),
            meta.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -9),
            chevron.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -16),
            chevron.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
        chevron.image = NSImage(systemSymbolName: "chevron.right", accessibilityDescription: "Opens")
        chevron.contentTintColor = .tertiaryLabelColor
        chevron.isHidden = true
    }
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    // A wrapping label needs its width to wrap onto a second line.
    override func layout() {
        let width = max(40, bounds.width - 34)
        if preview.preferredMaxLayoutWidth != width { preview.preferredMaxLayoutWidth = width }
        super.layout()
    }

    func show(_ row: NoteRow, scale: CGFloat) {
        label.isHidden = row.color == nil
        label.layer?.backgroundColor = row.color?.ns.withAlphaComponent(0.85).cgColor
        let ink = AppearancePreference.palette(for: UserDefaults.standard.string(forKey: "cardifyAppearance") ?? "")?.nsText ?? .labelColor
        title.font = .systemFont(ofSize: 14 * scale, weight: .semibold)
        title.textColor = ink
        title.stringValue = row.title
        preview.font = .systemFont(ofSize: 12 * scale)
        preview.textColor = .secondaryLabelColor
        preview.stringValue = row.preview.isEmpty && row.kind == .card ? "No additional text" : row.preview
        preview.isHidden = row.kind != .card
        meta.font = .systemFont(ofSize: 11 * scale)
        meta.textColor = .tertiaryLabelColor
        meta.stringValue = row.meta
        star.isHidden = !row.favorite
        chevron.isHidden = row.kind != .folder
        if let name = row.symbol {
            symbol.image = NSImage(systemSymbolName: name, accessibilityDescription: nil)?
                .withSymbolConfiguration(.init(pointSize: 9 * scale, weight: .semibold))
            symbol.isHidden = false
        } else {
            symbol.image = nil
            symbol.isHidden = true
        }
        toolTip = row.url?.path
        setAccessibilityLabel(row.title)
    }
}

/// A card's first words for the list, without Markdown symbols.
enum NotePreview {
    static func text(_ content: String) -> String {
        var body = content
        if let front = KasterFrontmatter.range(in: body) { body = (body as NSString).substring(from: NSMaxRange(front)) }
        // Skip the title line and empty lines; take enough for two lines.
        var lines: [Substring] = []
        var skippedTitle = false
        for line in body.split(separator: "\n", omittingEmptySubsequences: true) {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed.isEmpty { continue }
            if !skippedTitle && trimmed.hasPrefix("# ") { skippedTitle = true; continue }
            if trimmed.hasPrefix("[^") && trimmed.contains("]:") { continue }
            lines.append(line)
            if lines.count >= 4 { break }
        }
        let joined = lines.joined(separator: " ")
        let plain = joined.replacingOccurrences(of: "\\[\\^[^\\]]+\\]|[*_>`=~]|^#+ |\\[\\[|\\]\\]|<!--[^>]*-->", with: "", options: .regularExpression)
            .replacingOccurrences(of: "\\[([^\\]]*)\\]\\([^)]*\\)", with: "$1", options: .regularExpression)
            .replacingOccurrences(of: "#{1,6} ", with: "", options: .regularExpression)
            .replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespaces)
        return String(plain.prefix(220))
    }
}
