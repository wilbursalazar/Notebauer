import SwiftUI
import AppKit

// MARK: Editor tabs

struct EditorTab: Identifiable, Equatable {
    let url: URL?          // nil = the unsaved draft
    let title: String
    var id: String { url.map(KasterPathList.key) ?? "draft" }
}

struct EditorTabBar: View {
    @Environment(\.interfaceScale) private var scale
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @AppStorage("cardifyAppearance") private var appearance = AppearancePreference.system.rawValue
    let tabs: [EditorTab]
    let currentID: String
    let focused: Bool
    let onSelect: (EditorTab) -> Void
    let onClose: (EditorTab) -> Void
    let onNew: () -> Void
    var newLabel = "New Card"
    var onBeside: ((URL) -> Void)? = nil
    var onMakeMain: ((URL) -> Void)? = nil
    var onInspector: (() -> Void)? = nil
    /// Pulls a tab out into its own window, opened where it was dropped (screen point).
    var onTearOff: ((URL, CGPoint) -> Void)? = nil
    /// A torn-off window's tab dragged back onto this bar.
    var onDropWindow: ((UUID) -> Void)? = nil
    @State private var hovered: String?
    @State private var dropTargeted = false
    /// Tab width held after closing a tab with the pointer still in the bar (see TabStripLayout).
    @State private var frozen: CGFloat?
    /// The tabs need more room than the bar has, so "+" moves beside the pinned buttons.
    @State private var overflowing = false

    private var height: CGFloat { 34 * scale }
    /// The active tab is filled with the page behind the editor, so it reads as part of it.
    private var pageFill: Color { AppearancePreference.background(for: appearance) }

    var body: some View {
        HStack(spacing: 0) {
            GeometryReader { geometry in
                let newWidth = 28 * scale
                let active = tabs.firstIndex { $0.id == currentID }
                let available = geometry.size.width - newWidth - 8 * scale
                let widths = TabStripLayout.widths(count: tabs.count, active: active, available: available,
                                                   standard: 200 * scale, minActive: 110 * scale, minInactive: 44 * scale, frozen: frozen)
                let overflow = widths.reduce(0, +) > available + 0.5
                HStack(alignment: .bottom, spacing: 0) {
                    ForEach(Array(tabs.enumerated()), id: \.element.id) { index, tab in
                        tabView(tab, index: index, width: widths[index], widths: widths, active: active)
                            .transition(.asymmetric(insertion: .opacity.combined(with: .move(edge: .bottom)), removal: .opacity))
                    }
                    // Chrome keeps "+" right after the last tab.
                    if !overflow { action("plus", newLabel, onNew).frame(height: height - 4 * scale) }
                    Spacer(minLength: 0)
                }
                .onAppear { overflowing = overflow }
                .onChange(of: overflow) { overflowing = $0 }
                .padding(.leading, 6 * scale)
                .frame(width: geometry.size.width, height: geometry.size.height, alignment: .bottomLeading)
                .clipped()
                .animation(reduceMotion ? nil : KasterMotion.pane, value: tabs.map(\.id))
                .animation(reduceMotion ? nil : KasterMotion.pane, value: frozen)
            }
            .onHover { inside in if !inside && frozen != nil { frozen = nil } }
            HStack(spacing: 1) {
                if let url = tabs.first(where: { $0.id == currentID })?.url, let onBeside {
                    action("rectangle.split.2x1", "Open Beside") { onBeside(url) }
                }
                if let onInspector { action("sidebar.right", "Show or hide Preview and Board", onInspector) }
                if overflowing { action("plus", newLabel, onNew) }
            }.padding(.horizontal, 4 * scale).fixedSize().layoutPriority(1)
        }
        .frame(height: height)
        .background(Color.primary.opacity(0.05))
        .background(dropTargeted ? Color.accentColor.opacity(0.14) : .clear)
        .overlay(alignment: .bottom) { Rectangle().fill(Color(nsColor: .separatorColor)).frame(height: 1) }
        .onDrop(of: [.plainText], isTargeted: onDropWindow == nil ? nil : $dropTargeted) { providers in
            guard let onDropWindow, let provider = providers.first else { return false }
            _ = provider.loadObject(ofClass: NSString.self) { object, _ in
                guard let text = object as? String, let id = TornOffWindow.id(fromDrag: text) else { return }
                DispatchQueue.main.async { onDropWindow(id) }
            }
            return true
        }
    }

    private func action(_ symbol: String, _ label: String, _ perform: @escaping () -> Void) -> some View {
        Button(action: perform) {
            Image(systemName: symbol).font(.system(size: 12 * scale)).frame(width: 24 * scale, height: 26 * scale).contentShape(Rectangle())
        }
        .buttonStyle(KasterIconButtonStyle()).foregroundStyle(.secondary).help(label).accessibilityLabel(label)
    }

    private func tabView(_ tab: EditorTab, index: Int, width: CGFloat, widths: [CGFloat], active: Int?) -> some View {
        let selected = index == active
        let isHovered = hovered == tab.id
        let closable = tabs.count > 1 || tab.url != nil
        let showClose = closable && (selected || isHovered || TabStripLayout.showsClose(width: width, threshold: 96 * scale))
        // Chrome hides the separator beside the active and the hovered tab.
        let nextQuiet = index + 1 < tabs.count && (index + 1 == active || hovered == tabs[index + 1].id)
        let separator = !selected && !isHovered && !nextQuiet && index < tabs.count - 1
        return HStack(spacing: 2 * scale) {
            Text(tab.title).font(.system(size: 12 * scale, weight: selected ? .semibold : .regular))
                .lineLimit(1).fixedSize()
                .frame(minWidth: 0, maxWidth: .infinity, alignment: .leading)
                // Titles fade out at the edge instead of ending in "…".
                .mask(HStack(spacing: 0) {
                    Rectangle()
                    LinearGradient(colors: [.black, .clear], startPoint: .leading, endPoint: .trailing).frame(width: 14 * scale)
                })
                .clipped()
            if showClose {
                Button {
                    // Hold the widths so the next tab's close button slides under the pointer.
                    if index < tabs.count - 1 { frozen = width }
                    onClose(tab)
                } label: {
                    Image(systemName: "xmark").font(.system(size: 8.5 * scale, weight: .semibold))
                        .frame(width: 18 * scale, height: 18 * scale).contentShape(Circle())
                }
                .buttonStyle(KasterIconButtonStyle(circle: true)).foregroundStyle(.secondary).help("Close Tab")
            }
        }
        .foregroundStyle(selected ? .primary : .secondary)
        .padding(.leading, min(12 * scale, width / 5)).padding(.trailing, 6 * scale)
        .frame(width: width, height: height - 4 * scale)
        .clipped()
        .background {
            if selected {
                ChromeTabShape(radius: 8 * scale, flare: 6 * scale).fill(pageFill)
                    .overlay(ChromeTabShape(radius: 8 * scale, flare: 6 * scale).stroke(Color(nsColor: .separatorColor), lineWidth: 1).mask(alignment: .top) { Rectangle().padding(.bottom, 1) })
                    .overlay(alignment: .top) {
                        if focused { Capsule().fill(Color.accentColor).frame(height: 2).padding(.horizontal, 10 * scale) }
                    }
                    .padding(.bottom, -1)
            } else if isHovered {
                RoundedRectangle(cornerRadius: 7 * scale).fill(Color.primary.opacity(0.07))
                    .padding(.vertical, 3 * scale).padding(.horizontal, 2 * scale)
            }
        }
        .overlay(alignment: .trailing) {
            Rectangle().fill(Color(nsColor: .separatorColor)).frame(width: 1, height: 16 * scale).opacity(separator ? 1 : 0)
        }
        .zIndex(selected ? 1 : 0)
        .contentShape(Rectangle())
        .modifier(TearOffDrag(enabled: onTearOff != nil && tab.url != nil) { point in
            if let url = tab.url { onTearOff?(url, point) }
        })
        .onTapGesture { onSelect(tab) }
        .onHover { inside in
            withAnimation(KasterMotion.hover) { if inside { hovered = tab.id } else if hovered == tab.id { hovered = nil } }
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel(tab.title)
        .accessibilityAddTraits(selected ? [.isSelected, .isButton] : .isButton)
        .contextMenu {
            if let url = tab.url {
                if let onBeside { Button("Open Beside") { onBeside(url) } }
                if let onMakeMain { Button("Move to Main Editor") { onMakeMain(url) } }
                if let onTearOff { Button("Move to New Window") { onTearOff(url, NSEvent.mouseLocation) } }
            }
            Button("Close Tab") { onClose(tab) }
        }
        .help(tab.url?.path ?? "Unsaved draft")
    }
}

/// Chrome's tab: rounded top corners, with small outward curves at the bottom so it flows into
/// the page beneath.
struct ChromeTabShape: Shape {
    let radius: CGFloat
    let flare: CGFloat
    func path(in rect: CGRect) -> Path {
        var p = Path()
        let r = min(radius, rect.height / 2), f = min(flare, rect.width / 4)
        p.move(to: CGPoint(x: rect.minX - f, y: rect.maxY))
        p.addQuadCurve(to: CGPoint(x: rect.minX, y: rect.maxY - f), control: CGPoint(x: rect.minX, y: rect.maxY))
        p.addLine(to: CGPoint(x: rect.minX, y: rect.minY + r))
        p.addQuadCurve(to: CGPoint(x: rect.minX + r, y: rect.minY), control: CGPoint(x: rect.minX, y: rect.minY))
        p.addLine(to: CGPoint(x: rect.maxX - r, y: rect.minY))
        p.addQuadCurve(to: CGPoint(x: rect.maxX, y: rect.minY + r), control: CGPoint(x: rect.maxX, y: rect.minY))
        p.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY - f))
        p.addQuadCurve(to: CGPoint(x: rect.maxX + f, y: rect.maxY), control: CGPoint(x: rect.maxX, y: rect.maxY))
        p.closeSubpath()
        return p
    }
}

/// Small icon buttons with a soft rounded (or round) highlight on hover and press, as in Chrome.
struct KasterIconButtonStyle: ButtonStyle {
    var circle = false
    func makeBody(configuration: Configuration) -> some View {
        IconButtonBody(configuration: configuration, circle: circle)
    }
    private struct IconButtonBody: View {
        let configuration: ButtonStyleConfiguration
        let circle: Bool
        @State private var hovering = false
        var body: some View {
            configuration.label
                .background {
                    let fill = Color.primary.opacity(configuration.isPressed ? 0.16 : hovering ? 0.09 : 0)
                    if circle { Circle().fill(fill) } else { RoundedRectangle(cornerRadius: 6).fill(fill) }
                }
                .onHover { hovering = $0 }
                .animation(KasterMotion.hover, value: hovering)
        }
    }
}

// MARK: Formatting toolbar

enum KasterEditorMode: String, CaseIterable {
    case live, source
    var title: String { self == .live ? "Live" : "Source" }
}

struct KasterFormatBar: View {
    @Environment(\.interfaceScale) private var scale
    @AppStorage(AppearancePreference.accentKey) private var accentHex = ""
    let editor: EditorState
    @Binding var mode: String
    let onLinkNote: () -> Void
    let onZotero: () -> Void
    @AppStorage("cardifyAppearance") private var appearance = AppearancePreference.system.rawValue

    var body: some View {
        HStack(spacing: 2) {
            // Builds only the layout that fits (ViewThatFits rebuilt all three on every card opened).
            FirstFitting(count: 3, key: "\(scale)") { layout in
                switch layout {
                case 0: HStack(spacing: 2) { headingMenu; divider; emphasis; divider; inserts; divider; lists; moreMenu(compact: false); Spacer(minLength: 8) }
                case 1: HStack(spacing: 2) { headingMenu; emphasis; icon("link", "Link a card ([[ ]])", action: onLinkNote); moreMenu(compact: true); Spacer(minLength: 4) }
                default: HStack(spacing: 2) { moreMenu(compact: true); Spacer(minLength: 4) }
                }
            }
            Button(action: onZotero) { Label("Zotero", systemImage: "books.vertical").font(.system(size: 12 * scale)) }
                .buttonStyle(.borderless).fixedSize().help("Cite a Zotero source at the cursor (⌘⇧F)").padding(.trailing, 6 * scale)
            KasterModePicker(mode: $mode).fixedSize()
        }
        .padding(.horizontal, 10 * scale).frame(height: 38 * scale)
    }

    private var headingMenu: some View {
            Menu {
                Button("Heading 1") { heading(1) }
                Button("Heading 2") { heading(2) }
                Button("Heading 3") { heading(3) }
                Divider()
                Button("Body Text") { heading(0) }
            } label: { Text("Heading").font(.system(size: 12 * scale)) }
                .menuStyle(.borderlessButton).fixedSize().padding(.trailing, 6 * scale).help("Paragraph style")
    }
    @ViewBuilder private var emphasis: some View {
            icon("bold", "Bold (⌘B)") { editor.wrap("**") }.keyboardShortcut("b", modifiers: .command)
            icon("italic", "Italic (⌘I)") { editor.wrap("*") }.keyboardShortcut("i", modifiers: .command)
            icon("underline", "Underline (⌘U)") { wrap("<u>", "</u>") }.keyboardShortcut("u", modifiers: .command)
            icon("strikethrough", "Strikethrough") { editor.wrap("~~") }
    }
    @ViewBuilder private var inserts: some View {
            icon("link", "Link a card ([[ ]])", action: onLinkNote)
            icon("photo", "Insert image") { insertImage() }
            icon("tablecells", "Insert table") { editor.insert("\n| Column | Column | Column |\n| --- | --- | --- |\n|  |  |  |\n") }
    }
    @ViewBuilder private var lists: some View {
            icon("list.bullet", "Bulleted list") { editor.prefix("- ") }
            icon("list.number", "Numbered list") { editor.prefix("1. ") }
    }
    private func moreMenu(compact: Bool) -> some View {
            Menu {
                if compact {
                    headingMenu
                    Button("Bold") { editor.wrap("**") }
                    Button("Italic") { editor.wrap("*") }
                    Button("Underline") { wrap("<u>", "</u>") }
                    Button("Strikethrough") { editor.wrap("~~") }
                    Button("Link a Card…", action: onLinkNote)
                    Button("Insert Image…") { insertImage() }
                    Button("Insert Table") { editor.insert("\n| Column | Column | Column |\n| --- | --- | --- |\n|  |  |  |\n") }
                    Button("Bulleted List") { editor.prefix("- ") }
                    Button("Numbered List") { editor.prefix("1. ") }
                    Divider()
                }
                Button("Task") { editor.prefix("- [ ] ") }
                Button("Quote") { editor.prefix("> ") }
                Button("Inline Code") { editor.wrap("`") }
                Button("Divider") { editor.insert("\n---\n") }
                Divider()
                Button("Add Zotero Source…", action: onZotero)
            } label: { Image(systemName: "ellipsis") }
                .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize().padding(.horizontal, 6 * scale).help("More formatting")
    }

    private var divider: some View { Divider().frame(height: 16 * scale).padding(.horizontal, 5 * scale) }

    private func icon(_ name: String, _ help: String, action: @escaping () -> Void) -> some View {
        Button(action: action) { Image(systemName: name).font(.system(size: 13 * scale)).frame(width: 26 * scale, height: 24 * scale).contentShape(Rectangle()) }
            .buttonStyle(.borderless).foregroundStyle(.primary).help(help).accessibilityLabel(help)
    }

    private func heading(_ level: Int) {
        guard let view = editor.view else { return }
        let ns = view.string as NSString
        let line = ns.lineRange(for: NSRange(location: view.selectedRange().location, length: 0))
        let content = ns.substring(with: line)
        let stripped = content.replacingOccurrences(of: "^#{1,6} +", with: "", options: .regularExpression)
        let prefix = level == 0 ? "" : String(repeating: "#", count: level) + " "
        let replacement = prefix + stripped
        guard replacement != content else { return }
        view.insertText(replacement, replacementRange: line)
        view.setSelectedRange(NSRange(location: line.location + (replacement as NSString).length - (replacement.hasSuffix("\n") ? 1 : 0), length: 0))
        view.window?.makeFirstResponder(view)
    }

    private func wrap(_ open: String, _ close: String) {
        guard let view = editor.view else { return }
        let range = view.selectedRange()
        let selected = (view.string as NSString).substring(with: range)
        view.insertText(open + selected + close, replacementRange: range)
        view.setSelectedRange(NSRange(location: range.location + (open as NSString).length, length: range.length))
        view.window?.makeFirstResponder(view)
    }

    private func insertImage() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.image]; panel.canChooseDirectories = false
        guard panel.runModal() == .OK, let url = panel.url else { return }
        let alt = url.deletingPathExtension().lastPathComponent
        let path = url.path.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? url.path
        editor.insert("![\(alt)](\(path))")
    }
}

struct KasterModePicker: View {
    @Environment(\.interfaceScale) private var scale
    @AppStorage(AppearancePreference.accentKey) private var accentHex = ""
    @Binding var mode: String
    @AppStorage("cardifyAppearance") private var appearance = AppearancePreference.system.rawValue
    var body: some View {
        let accent = Color.accentColor
        HStack(spacing: 0) {
            ForEach(KasterEditorMode.allCases, id: \.rawValue) { option in
                let selected = (KasterEditorMode(rawValue: mode) ?? .live) == option
                Button { mode = option.rawValue } label: {
                    Text(option.title).font(.system(size: 12 * scale, weight: selected ? .semibold : .regular))
                        .foregroundColor(selected ? .white : .primary)
                        .padding(.horizontal, 12 * scale).padding(.vertical, 4 * scale)
                        .background(selected ? accent : Color.clear, in: RoundedRectangle(cornerRadius: 6))
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .help(option == .live ? "Styled Markdown: headings, emphasis, and links shown as you write" : "Plain Markdown source")
            }
        }
        .padding(2)
        .background(Color.secondary.opacity(0.12), in: RoundedRectangle(cornerRadius: 8))
    }
}

// MARK: Status bar

struct KasterStatusBar: View {
    @Environment(\.interfaceScale) private var scale
    let location: String
    let contents: String
    let status: String
    let autosaved: Bool
    /// Vaults used before, newest first (paths); the current one is marked.
    var recentVaults: [String] = []
    var currentVault: String = ""
    var onSwitchVault: ((String) -> Void)? = nil
    var onChooseVault: (() -> Void)? = nil
    var onOpenVault: (() -> Void)? = nil
    var body: some View {
        HStack(spacing: 10) {
            Menu {
                if !recentVaults.isEmpty {
                    Section("Vaults") {
                        ForEach(recentVaults, id: \.self) { path in
                            Button { onSwitchVault?(path) } label: {
                                if path == currentVault { Label((path as NSString).lastPathComponent, systemImage: "checkmark") }
                                else { Text((path as NSString).lastPathComponent) }
                            }
                            .help(path)
                            .disabled(path == currentVault)
                        }
                    }
                }
                Button("Choose Another Folder…") { onChooseVault?() }
                Divider()
                Button("Show in Finder") { onOpenVault?() }.disabled(onOpenVault == nil)
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: "folder").font(.system(size: 10 * scale))
                    Text(location).lineLimit(1).truncationMode(.middle)
                }.contentShape(Rectangle())
            }
            .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize()
            .help("Switch vaults, choose another notes folder, or show this one in Finder").accessibilityLabel("Notes folder menu")
            Spacer(minLength: 12)
            Text(status).lineLimit(1).truncationMode(.tail).foregroundStyle(.tertiary)
            Spacer(minLength: 12)
            WritingWordCount(text: contents)
            Divider().frame(height: 12 * scale)
            HStack(spacing: 4) {
                Image(systemName: autosaved ? "checkmark" : "circle.fill").font(.system(size: (autosaved ? 10 : 6) * scale, weight: .bold))
                    .foregroundStyle(autosaved ? Color.secondary : Color.orange)
                Text(autosaved ? "Autosaved" : "Draft")
            }
        }
        .font(.system(size: 11 * scale)).foregroundStyle(.secondary)
        .padding(.horizontal, 14 * scale).frame(height: 26 * scale)
    }
}

struct WritingWordCount: View {
    let text: String
    @State private var words: Int?

    var body: some View {
        Text(words.map { "\($0) \($0 == 1 ? "word" : "words")" } ?? "— words")
            .monospacedDigit()
            .task(id: text) {
                if words != nil {
                    do { try await Task.sleep(nanoseconds: 300_000_000) } catch { return }
                }
                let count = await Task.detached(priority: .utility) { KasterText.wordCount(text) }.value
                if !Task.isCancelled { words = count }
            }
    }
}
