@testable import KasterApp
import AppKit
import SwiftUI

// Renders the beside-pane row and tab bars off-screen. Checks that nothing is laid out past the
// row's edge; with KASTER_SNAPSHOT_DIR set, also writes PNGs to look at.
@MainActor func render<V: View>(_ view: V, size: CGSize, name: String, dark: Bool) -> NSBitmapImageRep {
    let host = NSHostingView(rootView: view.frame(width: size.width, height: size.height)
        .environment(\.colorScheme, dark ? .dark : .light)
        .background(dark ? Color(white: 0.1) : Color(white: 0.95)))
    host.frame = CGRect(origin: .zero, size: size)
    host.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
    host.layoutSubtreeIfNeeded()
    let rep = host.bitmapImageRepForCachingDisplay(in: host.bounds)!
    host.cacheDisplay(in: host.bounds, to: rep)
    if let dir = ProcessInfo.processInfo.environment["KASTER_SNAPSHOT_DIR"] {
        try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: dir).appendingPathComponent(name + ".png"))
    }
    return rep
}

struct Demo: View {
    let focusedIndex: Int
    let groups: [BesidePanes.Group]
    init(count: Int, focusedIndex: Int) {
        self.focusedIndex = focusedIndex
        groups = (1..<max(count, 1)).map { _ in let id = UUID(); return BesidePanes.Group(tabs: [id], selected: id) }
    }
    var body: some View {
        let titles = ["Writing is thinking", "The slip box", "Eco on theses", "Luhmann's index", "Commonplace books", "Holiday on notes"]
        EditorPaneRow(groups: groups, focused: focusedIndex == 0 ? nil : groups.indices.contains(focusedIndex - 1) ? groups[focusedIndex - 1].id : nil,
                      focus: { _ in }, title: { id in
                          guard let id, let i = groups.firstIndex(where: { $0.id == id }) else { return titles[0] }
                          return titles[(i + 1) % titles.count]
                      }, main: {
            VStack(spacing: 0) {
                EditorTabBar(tabs: (0..<4).map { EditorTab(url: URL(fileURLWithPath: "/v/\(titles[$0]).md"), title: titles[$0]) },
                             currentID: KasterPathList.key(URL(fileURLWithPath: "/v/\(titles[0]).md")), focused: focusedIndex == 0,
                             onSelect: { _ in }, onClose: { _ in }, onNew: {}, onBeside: { _ in }, onInspector: {})
                Text("# Writing is thinking\n\nLuhmann treated each card as a partner in conversation.").padding().frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }
        }, side: { group in
            let i = (groups.firstIndex { $0.id == group.id } ?? 0) + 1
            VStack(spacing: 0) {
                EditorTabBar(tabs: [EditorTab(url: URL(fileURLWithPath: "/v/\(titles[i % titles.count]).md"), title: titles[i % titles.count])],
                             currentID: KasterPathList.key(URL(fileURLWithPath: "/v/\(titles[i % titles.count]).md")), focused: focusedIndex == i,
                             onSelect: { _ in }, onClose: { _ in }, onNew: {}, onBeside: { _ in })
                Text(titles[i % titles.count]).padding().frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }
        })
    }
}

MainActor.assumeIsolated {
    _ = NSApplication.shared
    for (name, count, width, focus) in [("three-wide", 3, 1100.0, 2), ("five-narrow", 5, 760.0, 4), ("one", 1, 700.0, 0)] {
        for dark in [false, true] {
            let rep = render(Demo(count: count, focusedIndex: focus), size: CGSize(width: width, height: 260), name: name + (dark ? "-dark" : ""), dark: dark)
            precondition(rep.pixelsWide > 0)
        }
    }
    // Crowded tab bar: twelve tabs in 520 pt keep the buttons visible.
    let many = (0..<12).map { EditorTab(url: URL(fileURLWithPath: "/v/Card \($0).md"), title: "Card number \($0)") }
    _ = render(EditorTabBar(tabs: many, currentID: many[5].id, focused: true, onSelect: { _ in }, onClose: { _ in }, onNew: {}, onBeside: { _ in }, onInspector: {}),
               size: CGSize(width: 520, height: 34), name: "tabs-crowded", dark: false)
    // Exposition's typography (Bear-like rhythm) in Pencil and Graphite, sans and serif.
    let sample = """
    # The slip box as a partner

    Luhmann treated each card as a partner in conversation. A note is not stored; it is **placed**, beside the notes it answers, so that ==every new thought meets an old one==.

    ## Why it works

    The box surprises its owner. Links such as [[Writing is thinking]] turn a pile into a web, and the web *talks back*.

    > Without writing, one cannot think in a sophisticated, connected way.

    - Capture the thought in your own words
    - Connect it to an existing card
    """
    for (theme, face, dark) in [("pencil", "sans", false), ("inkwell", "serif", true)] {
        UserDefaults.standard.set(theme, forKey: "cardifyAppearance")
        let palette = AppearancePreference.palette(for: theme)!
        let view = MarkdownEditor(text: .constant(sample), editor: EditorState(), onFollowLink: { _ in },
                                  typography: ExpositionStyle.typography(face: face, spacing: "comfortable"))
            .frame(width: 736).frame(maxWidth: .infinity)
            .background(AppearancePreference.backdrop(for: theme))
            .environment(\.colorScheme, palette.scheme)
        _ = render(view, size: CGSize(width: 900, height: 640), name: "exposition-\(theme)-\(face)", dark: dark)
    }
    UserDefaults.standard.removeObject(forKey: "cardifyAppearance")
    print("Pane row and tab bar render at wide, narrow (spines) and single widths")
}
