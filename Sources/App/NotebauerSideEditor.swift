import SwiftUI

struct EditorPaneRow<Main: View, Side: View>: View {
    @Environment(\.interfaceScale) private var scale
    let groups: [BesidePanes.Group]
    /// The focused pane (nil = the main editor); it never folds into a spine.
    let focused: UUID?
    let focus: (UUID?) -> Void
    /// A pane's card title, shown on its spine (nil = the main editor).
    let title: (UUID?) -> String
    @ViewBuilder let main: () -> Main
    @ViewBuilder let side: (BesidePanes.Group) -> Side
    /// Each pane's share of the row, set by dragging a divider; empty = equal shares.
    @State private var weights: [UUID?: CGFloat] = [:]
    @State private var dragStart: [UUID?: CGFloat]?

    private var ids: [UUID?] { [nil] + groups.map { Optional($0.id) } }
    private var minWidth: CGFloat { 200 * scale }
    private var spineWidth: CGFloat { 30 * scale }
    /// Chrome's split view: with panes beside, each is a rounded card with a small gap around it.
    private var split: Bool { !groups.isEmpty }
    private var gap: CGFloat { split ? 6 * scale : 0 }
    private var radius: CGFloat { 10 * scale }

    var body: some View {
        GeometryReader { outer in
            let inner = CGSize(width: max(0, outer.size.width - 2 * gap), height: max(0, outer.size.height - 2 * gap))
            let ids = self.ids
            let layout = PaneLayout.compute(width: inner.width, count: ids.count,
                                            focused: ids.firstIndex(of: focused) ?? 0, weights: ids.map { weights[$0] },
                                            minWidth: split ? minWidth : 0, spine: spineWidth, divider: split ? gap : 1)
            HStack(spacing: 0) {
                // Identified by group, so a pane keeps its editor when others open or close around it.
                ForEach(layout.items.map { PaneSlot(id: ids[$0.index], item: $0) }) { slot in
                    let item = slot.item, id = slot.id
                    let shape = RoundedRectangle(cornerRadius: split ? radius : 0, style: .continuous)
                    pane(item.index)
                        .frame(width: item.kind == .pane ? item.width : max(minWidth, item.width))
                        .frame(width: item.width, alignment: .leading)
                        .clipShape(shape)
                        .overlay { if item.kind == .spine { PaneSpine(title: title(id)) { focus(id) }.clipShape(shape) } }
                        .overlay {
                            if split {
                                // The active pane is outlined, as in Chrome's split view.
                                let active = item.kind == .pane && id == focused
                                shape.strokeBorder(active ? Color.accentColor.opacity(0.75) : Color(nsColor: .separatorColor),
                                                   lineWidth: active ? 1.5 : 1)
                                    .animation(NotebauerMotion.hover, value: active)
                                    .allowsHitTesting(false)
                            }
                        }
                    if item.index < ids.count - 1 {
                        let next = layout.items[item.index + 1]
                        if item.kind == .pane && next.kind == .pane {
                            PaneDivider(width: split ? gap : 1,
                                        onDrag: { drag(item.index, by: $0, layout: layout) },
                                        onEnd: { dragStart = nil },
                                        onReset: { withAnimation(NotebauerMotion.pane) { weights = [:] } })
                        } else {
                            Color.clear.frame(width: split ? gap : 1)
                        }
                    }
                }
            }
            .frame(width: inner.width, height: inner.height, alignment: .leading)
            .background {
                if !groups.isEmpty {
                    PaneClickArea { x in if let i = layout.pane(at: x), layout.items[i].kind == .pane { focus(ids[i]) } }
                }
            }
            .padding(gap)
            // Opening, closing and folding glide; dragging a divider follows the pointer exactly.
            .animation(NotebauerMotion.pane, value: layout.items.map { "\($0.index)\($0.kind)" } + groups.map(\.id.uuidString))
        }
    }

    @ViewBuilder private func pane(_ index: Int) -> some View {
        if index == 0 { main() } else { side(groups[index - 1]).id(groups[index - 1].id) }
    }

    /// Dragging the divider after pane `index` moves width between it and the next pane, each
    /// kept at least `minWidth` wide.
    private func drag(_ index: Int, by translation: CGFloat, layout: PaneLayout) {
        let ids = self.ids
        if dragStart == nil {
            var start: [UUID?: CGFloat] = [:]
            for item in layout.items where item.kind == .pane { start[ids[item.index]] = item.width }
            dragStart = start
        }
        guard let start = dragStart, let a = start[ids[index]], let b = start[ids[index + 1]] else { return }
        let left = min(max(a + translation, minWidth), a + b - minWidth)
        var next = weights
        for (id, width) in start { next[id] = width }
        next[ids[index]] = left
        next[ids[index + 1]] = a + b - left
        var transaction = Transaction(); transaction.disablesAnimations = true
        withTransaction(transaction) { weights = next }
    }
}

private struct PaneSlot: Identifiable {
    let id: UUID?
    let item: PaneLayout.Item
}

/// A divider between two open panes: 1 pt to look at, easy to grab, highlighted under the pointer.
/// Drag to resize; double-click to make the panes equal again.
struct PaneDivider: View {
    var width: CGFloat = 1
    let onDrag: (CGFloat) -> Void
    let onEnd: () -> Void
    let onReset: () -> Void
    @State private var hovering = false
    @State private var dragging = false

    var body: some View {
        let active = hovering || dragging
        // In the gap between pane cards: a short grip that appears under the pointer (Chrome);
        // between plain panes: a hairline that lights up.
        ZStack {
            if width > 2 {
                Capsule().fill(active ? Color.accentColor.opacity(0.8) : Color.primary.opacity(0.18))
                    .frame(width: 3, height: active ? 44 : 28)
                    .opacity(active ? 1 : 0.0)
            } else {
                Rectangle().fill(active ? Color.accentColor.opacity(0.55) : Color(nsColor: .separatorColor))
                    .frame(width: active ? 2 : 1)
            }
        }
        .animation(NotebauerMotion.hover, value: active)
        .frame(width: width)
        .frame(maxHeight: .infinity)
            .overlay(Color.clear.frame(width: max(9, width + 4)).contentShape(Rectangle())
                .onHover { inside in
                    hovering = inside
                    if inside { NSCursor.resizeLeftRight.push() } else if !dragging { NSCursor.pop() }
                }
                .gesture(DragGesture(minimumDistance: 1, coordinateSpace: .global)
                    .onChanged { value in dragging = true; onDrag(value.translation.width) }
                    .onEnded { _ in
                        dragging = false; onEnd()
                        if !hovering { NSCursor.pop() }
                    })
                .onTapGesture(count: 2, perform: onReset))
            .help("Drag to resize. Double-click to make the panes equal.")
            .accessibilityLabel("Resize panes")
    }
}

/// A folded pane: a slim strip with the card's title running down it. Click to open it again.
struct PaneSpine: View {
    @Environment(\.interfaceScale) private var scale
    let title: String
    let open: () -> Void
    @State private var hovering = false

    var body: some View {
        Button(action: open) {
            ZStack(alignment: .top) {
                Rectangle().fill(.background)
                Rectangle().fill(Color.primary.opacity(hovering ? 0.09 : 0.045))
                Text(title)
                    .font(.system(size: 12 * scale, weight: .medium))
                    .lineLimit(1).truncationMode(.tail)
                    .foregroundStyle(hovering ? .primary : .secondary)
                    .fixedSize()
                    .rotationEffect(.degrees(90), anchor: .topLeading)
                    .offset(x: 21 * scale, y: 14 * scale)
                    .frame(width: 30 * scale, alignment: .topLeading)
            }
            .clipped()
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { hovering = $0 }
        .animation(NotebauerMotion.hover, value: hovering)
        .help("Open \(title)")
        .accessibilityLabel("Folded pane: \(title). Open it.")
    }
}

/// Observe mouse-down before text views and tab controls handle it, without intercepting the click.
struct PaneClickArea: NSViewRepresentable {
    /// Called with the click's x position in this view.
    let clicked: (CGFloat) -> Void

    func makeNSView(context: Context) -> Area { Area() }
    func updateNSView(_ view: Area, context: Context) { view.clicked = clicked }
    static func dismantleNSView(_ view: Area, coordinator: ()) { view.stop() }

    final class Area: NSView {
        var clicked: ((CGFloat) -> Void)?
        private var monitor: Any?
        override func hitTest(_ point: NSPoint) -> NSView? { nil }
        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            stop()
            guard window != nil else { return }
            monitor = NSEvent.addLocalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown]) { [weak self] event in
                guard let self, let window = self.window, event.window === window else { return event }
                let point = self.convert(event.locationInWindow, from: nil)
                if self.visibleRect.contains(point) { self.clicked?(point.x) }
                return event
            }
        }
        func stop() { if let monitor { NSEvent.removeMonitor(monitor); self.monitor = nil } }
    }
}

struct SideEditorPane: View {
    @Binding var content: String
    let tab: EditorTab
    let tabs: [EditorTab]
    let focused: Bool
    let writable: Bool
    let select: (EditorTab) -> Void
    let close: (EditorTab) -> Void
    let add: () -> Void
    let beside: (URL) -> Void
    let makeMain: (URL) -> Void
    let follow: (CardLinkTarget) -> Void
    let editor: EditorState
    var tearOff: ((URL, CGPoint) -> Void)? = nil
    @AppStorage("kasterEditorMode") private var editorMode = NotebauerEditorMode.live.rawValue

    var body: some View {
        VStack(spacing: 0) {
            EditorTabBar(tabs: tabs, currentID: tab.id, focused: focused, onSelect: select, onClose: close, onNew: add,
                         newLabel: "Open a card in this pane", onBeside: beside, onMakeMain: makeMain, onTearOff: tearOff)
            MarkdownEditor(text: $content, editor: editor, onFollowLink: follow,
                           live: (NotebauerEditorMode(rawValue: editorMode) ?? .live) == .live)
                .disabled(!writable)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}
