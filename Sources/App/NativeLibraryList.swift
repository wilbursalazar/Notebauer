import SwiftUI
import AppKit

// MARK: The Library pane, native (AppKit source list), as in Bear

/// One row of the Library: a section heading, a smart list, an action, a tag or theme, or a folder.
struct LibraryNode: Equatable {
    enum Kind: Equatable { case group, nav, action, tag, folder, note }
    let id: String
    let kind: Kind
    let title: String
    var symbol: String? = nil
    var count: Int? = nil
    /// A shortcut shown at the right (⌘F), or a short note.
    var detail: String? = nil
    /// Drawn chosen (a tag that's part of the current tag filter).
    var chosen = false
    var children: [LibraryNode] = []
}

/// The outline's items: classes (NSOutlineView keeps items by identity), reused by id.
final class LibraryOutlineItem: NSObject {
    var node: LibraryNode
    var children: [LibraryOutlineItem] = []
    init(_ node: LibraryNode) { self.node = node }
}

/// The Library as a source-list outline: section headings that fold, smart lists with counts,
/// tags (⌘-click to combine), and the folder tree, which takes dropped cards, folders and files.
struct NativeLibraryList: NSViewRepresentable {
    let nodes: [LibraryNode]
    /// The row shown selected (the current list), if any.
    let selectedID: String?
    let collapsedSections: Set<String>
    let expandedFolders: Set<String>
    var scale: CGFloat = 1
    let onSelect: (String, _ command: Bool) -> Void
    let onSectionFolded: (String, Bool) -> Void
    let onFolderExpanded: (String, Bool) -> Void
    let menu: (String?) -> [MenuEntry]
    let dragURL: (String) -> URL?
    /// Files dropped on a folder ("" = the top of the notes folder).
    let onDrop: ([URL], String) -> Bool
    /// Cards dropped on a stack, theme or tag (its row id): they join the stack, or take the tag.
    var onDropOnStack: (([URL], String) -> Bool)? = nil
    static func takesCards(_ id: String) -> Bool { id.hasPrefix("stack:") || id.hasPrefix("theme:") || id.hasPrefix("tag:") }

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeNSView(context: Context) -> NSScrollView {
        let outline = NSOutlineView()
        outline.style = .plain
        outline.selectionHighlightStyle = .regular
        outline.headerView = nil
        outline.backgroundColor = .clear
        outline.floatsGroupRows = false
        outline.indentationPerLevel = 12
        outline.autoresizesOutlineColumn = false
        outline.focusRingType = .none
        outline.rowSizeStyle = .custom
        let column = NSTableColumn(identifier: .init("library"))
        column.resizingMask = .autoresizingMask
        outline.addTableColumn(column)
        outline.outlineTableColumn = column
        outline.columnAutoresizingStyle = .uniformColumnAutoresizingStyle
        outline.dataSource = context.coordinator
        outline.delegate = context.coordinator
        outline.registerForDraggedTypes([.fileURL])
        outline.setDraggingSourceOperationMask([.move, .copy], forLocal: true)
        outline.draggingDestinationFeedbackStyle = .sourceList
        let menu = NSMenu()
        menu.delegate = context.coordinator
        outline.menu = menu
        let scroll = NSScrollView()
        scroll.documentView = outline
        scroll.hasVerticalScroller = true
        scroll.autohidesScrollers = true
        scroll.scrollerStyle = .overlay
        scroll.drawsBackground = false
        scroll.automaticallyAdjustsContentInsets = false
        scroll.contentInsets = NSEdgeInsets(top: 6, left: 0, bottom: 10, right: 0)
        context.coordinator.outline = outline
        context.coordinator.apply(self, force: true)
        return scroll
    }

    func updateNSView(_ scroll: NSScrollView, context: Context) { context.coordinator.apply(self, force: false) }

    @MainActor final class Coordinator: NSObject, NSOutlineViewDataSource, NSOutlineViewDelegate, NSMenuDelegate {
        var parent: NativeLibraryList
        weak var outline: NSOutlineView?
        private var roots: [LibraryOutlineItem] = []
        private var byID: [String: LibraryOutlineItem] = [:]
        private var shown: [LibraryNode] = []
        private var programmatic = false
        private var theme = UserDefaults.standard.string(forKey: "cardifyAppearance") ?? ""
        init(_ parent: NativeLibraryList) { self.parent = parent }

        func apply(_ next: NativeLibraryList, force: Bool) {
            parent = next
            guard let outline else { return }
            // Rows take the theme's text colour when drawn: a new theme redraws them.
            let current = UserDefaults.standard.string(forKey: "cardifyAppearance") ?? ""
            let recolour = current != theme
            theme = current
            if force || recolour || next.nodes != shown {
                shown = next.nodes
                var reuse = byID
                byID = [:]
                func build(_ node: LibraryNode) -> LibraryOutlineItem {
                    let item = reuse.removeValue(forKey: node.id) ?? LibraryOutlineItem(node)
                    item.node = node
                    item.children = node.children.map(build)
                    byID[node.id] = item
                    return item
                }
                roots = next.nodes.map(build)
                programmatic = true
                outline.reloadData()
                restoreExpansion(roots)
                programmatic = false
            }
            syncSelection()
        }

        /// Sections open unless folded; folders as the person left them.
        private func restoreExpansion(_ items: [LibraryOutlineItem]) {
            guard let outline else { return }
            for item in items where !item.children.isEmpty {
                let open: Bool
                switch item.node.kind {
                case .group: open = !parent.collapsedSections.contains(item.node.title)
                case .folder: open = parent.expandedFolders.contains(String(item.node.id.dropFirst("folder:".count)))
                default: open = true
                }
                if open { outline.expandItem(item); restoreExpansion(item.children) } else { outline.collapseItem(item) }
            }
        }

        private func syncSelection() {
            guard let outline else { return }
            let row = parent.selectedID.flatMap { byID[$0] }.map { outline.row(forItem: $0) } ?? -1
            let wanted = row >= 0 ? IndexSet(integer: row) : IndexSet()
            if outline.selectedRowIndexes != wanted {
                programmatic = true
                outline.selectRowIndexes(wanted, byExtendingSelection: false)
                programmatic = false
            }
        }

        // MARK: Data

        func outlineView(_ outlineView: NSOutlineView, numberOfChildrenOfItem item: Any?) -> Int {
            (item as? LibraryOutlineItem)?.children.count ?? roots.count
        }
        func outlineView(_ outlineView: NSOutlineView, child index: Int, ofItem item: Any?) -> Any {
            (item as? LibraryOutlineItem)?.children[index] ?? roots[index]
        }
        func outlineView(_ outlineView: NSOutlineView, isItemExpandable item: Any) -> Bool {
            !((item as? LibraryOutlineItem)?.children.isEmpty ?? true)
        }
        func outlineView(_ outlineView: NSOutlineView, isGroupItem item: Any) -> Bool {
            (item as? LibraryOutlineItem)?.node.kind == .group
        }
        func outlineView(_ outlineView: NSOutlineView, shouldSelectItem item: Any) -> Bool {
            guard let node = (item as? LibraryOutlineItem)?.node else { return false }
            return node.kind != .group && node.kind != .note
        }
        func outlineView(_ outlineView: NSOutlineView, heightOfRowByItem item: Any) -> CGFloat {
            let node = (item as? LibraryOutlineItem)?.node
            if node?.kind == .group { return (28 * parent.scale).rounded() }
            if node?.kind == .note { return (44 * parent.scale).rounded() }
            return (28 * parent.scale).rounded()
        }

        func outlineView(_ outlineView: NSOutlineView, viewFor tableColumn: NSTableColumn?, item: Any) -> NSView? {
            guard let node = (item as? LibraryOutlineItem)?.node else { return nil }
            if node.kind == .group {
                let cell = outlineView.makeView(withIdentifier: .init("group"), owner: nil) as? LibraryGroupCell ?? LibraryGroupCell()
                cell.identifier = .init("group")
                cell.label.stringValue = node.title
                cell.label.font = .systemFont(ofSize: 11 * parent.scale, weight: .semibold)
                return cell
            }
            let cell = outlineView.makeView(withIdentifier: .init("row"), owner: nil) as? LibraryRowCell ?? LibraryRowCell()
            cell.identifier = .init("row")
            cell.show(node, scale: parent.scale)
            return cell
        }

        func outlineView(_ outlineView: NSOutlineView, rowViewForItem item: Any) -> NSTableRowView? {
            let view = outlineView.makeView(withIdentifier: .init("libraryRow"), owner: nil) as? LibraryRowView ?? LibraryRowView()
            view.identifier = .init("libraryRow")
            return view
        }

        // MARK: Choosing and folding

        func outlineViewSelectionDidChange(_ notification: Notification) {
            guard !programmatic, let outline, outline.selectedRow >= 0,
                  let item = outline.item(atRow: outline.selectedRow) as? LibraryOutlineItem else { return }
            let command = NSEvent.modifierFlags.contains(.command)
            parent.onSelect(item.node.id, command)
            // Actions (Search, Boards…) don't stay selected; the current list does.
            DispatchQueue.main.async { [weak self] in self?.syncSelection() }
        }

        func outlineViewItemDidExpand(_ notification: Notification) { folded(notification, open: true) }
        func outlineViewItemDidCollapse(_ notification: Notification) { folded(notification, open: false) }
        private func folded(_ notification: Notification, open: Bool) {
            guard !programmatic, let item = notification.userInfo?["NSObject"] as? LibraryOutlineItem else { return }
            switch item.node.kind {
            case .group: parent.onSectionFolded(item.node.title, open)
            case .folder: parent.onFolderExpanded(String(item.node.id.dropFirst("folder:".count)), open)
            default: break
            }
        }

        // MARK: Right-click

        func menuNeedsUpdate(_ menu: NSMenu) {
            menu.removeAllItems()
            guard let outline else { return }
            let row = outline.clickedRow
            let id = row >= 0 ? (outline.item(atRow: row) as? LibraryOutlineItem)?.node.id : nil
            for item in MenuEntry.menu(parent.menu(id)).items { item.menu?.removeItem(item); menu.addItem(item) }
        }

        // MARK: Drag and drop

        func outlineView(_ outlineView: NSOutlineView, pasteboardWriterForItem item: Any) -> NSPasteboardWriting? {
            guard let id = (item as? LibraryOutlineItem)?.node.id, let url = parent.dragURL(id) else { return nil }
            return url as NSURL
        }

        /// A folder takes the drop; the Folders heading means the top of the notes folder.
        private func destination(_ item: Any?) -> String? {
            // Empty space below the folders: the top of the notes folder.
            guard let item else { return "" }
            guard let node = (item as? LibraryOutlineItem)?.node else { return nil }
            if node.kind == .folder { return String(node.id.dropFirst("folder:".count)) }
            if node.id == "nav:manuscripts" { return Exposition.directory }
            if node.kind == .group && node.title == "Folders" { return "" }
            return nil
        }

        func outlineView(_ outlineView: NSOutlineView, validateDrop info: NSDraggingInfo, proposedItem item: Any?,
                         proposedChildIndex index: Int) -> NSDragOperation {
            guard info.draggingPasteboard.canReadObject(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) else { return [] }
            if let id = (item as? LibraryOutlineItem)?.node.id, NativeLibraryList.takesCards(id), parent.onDropOnStack != nil {
                if index != NSOutlineViewDropOnItemIndex { outlineView.setDropItem(item, dropChildIndex: NSOutlineViewDropOnItemIndex) }
                return .copy
            }
            guard destination(item) != nil else { return [] }
            // Drop onto the folder itself, not between its children.
            if index != NSOutlineViewDropOnItemIndex { outlineView.setDropItem(item, dropChildIndex: NSOutlineViewDropOnItemIndex) }
            return info.draggingSource is NSOutlineView || info.draggingSource is NSTableView ? .move : .copy
        }

        func outlineView(_ outlineView: NSOutlineView, acceptDrop info: NSDraggingInfo, item: Any?, childIndex index: Int) -> Bool {
            if let id = (item as? LibraryOutlineItem)?.node.id, NativeLibraryList.takesCards(id), let onDropOnStack = parent.onDropOnStack {
                let urls = info.draggingPasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL] ?? []
                return !urls.isEmpty && onDropOnStack(urls, id)
            }
            guard let path = destination(item) else { return false }
            let urls = info.draggingPasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL] ?? []
            return !urls.isEmpty && parent.onDrop(urls, path)
        }
    }
}

/// A Library row: the same soft accent selection as the card list, so the two panes match.
final class LibraryRowView: HoverRowView {
    override func drawSelection(in dirtyRect: NSRect) {
        guard selectionHighlightStyle != .none else { return }
        KasterAccent.ns.withAlphaComponent(isEmphasized ? 0.24 : 0.18).setFill()
        NSBezierPath(roundedRect: bounds.insetBy(dx: 6, dy: 1), xRadius: 7, yRadius: 7).fill()
    }
    override func drawBackground(in dirtyRect: NSRect) {
        super.drawBackground(in: dirtyRect)
        drawHover(in: bounds.insetBy(dx: 6, dy: 1))
    }
    override var interiorBackgroundStyle: NSView.BackgroundStyle { .normal }
    override var isEmphasized: Bool { get { super.isEmphasized } set { super.isEmphasized = newValue } }
}

final class LibraryGroupCell: NSTableCellView {
    let label = NSTextField(labelWithString: "")
    override init(frame: NSRect) {
        super.init(frame: frame)
        label.textColor = .secondaryLabelColor
        label.translatesAutoresizingMaskIntoConstraints = false
        addSubview(label)
        NSLayoutConstraint.activate([label.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 2),
                                     label.centerYAnchor.constraint(equalTo: centerYAnchor, constant: 2)])
    }
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }
}

/// A Library row: an icon, the name, and a count (or shortcut) at the right.
final class LibraryRowCell: NSTableCellView {
    private let icon = NSImageView()
    private let label = NSTextField(labelWithString: "")
    private let count = NSTextField(labelWithString: "")

    override init(frame: NSRect) {
        super.init(frame: frame)
        for view in [icon, label, count] as [NSView] { view.translatesAutoresizingMaskIntoConstraints = false; addSubview(view) }
        label.lineBreakMode = .byTruncatingMiddle
        label.maximumNumberOfLines = 2
        label.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        count.alignment = .right
        count.setContentHuggingPriority(.required, for: .horizontal)
        count.setContentCompressionResistancePriority(.required, for: .horizontal)
        NSLayoutConstraint.activate([
            icon.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 2),
            icon.centerYAnchor.constraint(equalTo: centerYAnchor),
            icon.widthAnchor.constraint(equalToConstant: 18),
            label.leadingAnchor.constraint(equalTo: icon.trailingAnchor, constant: 6),
            label.centerYAnchor.constraint(equalTo: centerYAnchor),
            count.leadingAnchor.constraint(greaterThanOrEqualTo: label.trailingAnchor, constant: 6),
            count.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -8),
            count.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    func show(_ node: LibraryNode, scale: CGFloat) {
        label.font = .systemFont(ofSize: (node.kind == .note ? 11 : 13) * scale)
        label.textColor = node.kind == .note ? .secondaryLabelColor : (AppearancePreference.palette(for: UserDefaults.standard.string(forKey: "cardifyAppearance") ?? "")?.nsText ?? .labelColor)
        label.stringValue = node.title
        label.maximumNumberOfLines = node.kind == .note ? 3 : 1
        label.preferredMaxLayoutWidth = node.kind == .note ? max(60, bounds.width - 30) : 0
        if let symbol = node.symbol {
            icon.image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil)?
                .withSymbolConfiguration(.init(pointSize: 13 * scale, weight: .regular))
            icon.contentTintColor = node.chosen ? .controlAccentColor : (node.kind == .action ? .secondaryLabelColor : .controlAccentColor)
            icon.isHidden = false
        } else {
            icon.image = nil
            icon.isHidden = true
        }
        count.font = node.count != nil ? .monospacedDigitSystemFont(ofSize: 11 * scale, weight: .medium) : .systemFont(ofSize: 11 * scale)
        count.textColor = node.count != nil ? .secondaryLabelColor : .tertiaryLabelColor
        count.stringValue = node.count.map(String.init) ?? node.detail ?? ""
        toolTip = node.kind == .folder ? String(node.id.dropFirst("folder:".count)) : nil
        setAccessibilityLabel(node.title)
    }
}
