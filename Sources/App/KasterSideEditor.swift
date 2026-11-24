import SwiftUI

struct EditorPaneRow<Main: View, Side: View>: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let groups: [BesidePanes.Group]
    let reveal: UUID?
    let focus: (UUID?) -> Void
    @ViewBuilder let main: () -> Main
    @ViewBuilder let side: (BesidePanes.Group) -> Side

    var body: some View {
        GeometryReader { geometry in
            let count = CGFloat(groups.count + 1)
            let width = groups.isEmpty ? geometry.size.width : max(320, (geometry.size.width - count + 1) / count)
            ScrollViewReader { scroll in
                ScrollView(.horizontal) {
                    HStack(spacing: 0) {
                        main().frame(width: width)
                        ForEach(groups) { group in
                            Divider().frame(width: 1)
                            side(group).frame(width: width).id(group.id)
                        }
                    }.frame(height: geometry.size.height)
                        .background {
                            if !groups.isEmpty {
                                PaneClickArea(paneWidth: width, groupIDs: groups.map(\.id), focus: focus)
                            }
                        }
                }
                .onChange(of: reveal) { id in
                    if let id {
                        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) { scroll.scrollTo(id, anchor: .trailing) }
                    }
                }
            }
        }
    }
}

/// Observe mouse-down before text views and tab controls handle it, without intercepting the click.
struct PaneClickArea: NSViewRepresentable {
    let paneWidth: CGFloat
    let groupIDs: [UUID]
    let focus: (UUID?) -> Void

    func makeNSView(context: Context) -> Area { Area() }
    func updateNSView(_ view: Area, context: Context) {
        view.clicked = { x in
            let i = Int(x / (paneWidth + 1))
            if i == 0 { focus(nil) }
            else if groupIDs.indices.contains(i - 1) { focus(groupIDs[i - 1]) }
        }
    }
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
    @AppStorage("kasterEditorMode") private var editorMode = KasterEditorMode.live.rawValue

    var body: some View {
        VStack(spacing: 0) {
            EditorTabBar(tabs: tabs, currentID: tab.id, focused: focused, onSelect: select, onClose: close, onNew: add,
                         newLabel: "Open a card in this pane", onBeside: beside, onMakeMain: makeMain)
            Divider()
            MarkdownEditor(text: $content, editor: editor, onFollowLink: follow,
                           live: (KasterEditorMode(rawValue: editorMode) ?? .live) == .live)
                .disabled(!writable)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}
