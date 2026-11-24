import SwiftUI

struct EditorPaneRow<Main: View, Side: View>: View {
    let groups: [BesidePanes.Group]
    let reveal: UUID?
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
                }
                .onChange(of: reveal) { id in if let id { scroll.scrollTo(id, anchor: .trailing) } }
            }
        }
    }
}

struct SideEditorPane: View {
    @Binding var content: String
    let tab: EditorTab
    let tabs: [EditorTab]
    let writable: Bool
    let select: (EditorTab) -> Void
    let close: (EditorTab) -> Void
    let add: () -> Void
    let beside: (URL) -> Void
    let makeMain: (URL) -> Void
    let follow: (CardLinkTarget) -> Void
    @StateObject private var editor = EditorState()
    @AppStorage("kasterEditorMode") private var editorMode = KasterEditorMode.live.rawValue

    var body: some View {
        VStack(spacing: 0) {
            EditorTabBar(tabs: tabs, currentID: tab.id, onSelect: select, onClose: close, onNew: add,
                         newLabel: "Open a card in this pane", onBeside: beside, onMakeMain: makeMain)
            Divider()
            MarkdownEditor(text: $content, editor: editor, onFollowLink: follow,
                           live: (KasterEditorMode(rawValue: editorMode) ?? .live) == .live)
                .disabled(!writable)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}
