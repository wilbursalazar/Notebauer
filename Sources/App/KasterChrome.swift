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
    let tabs: [EditorTab]
    let currentID: String
    let focused: Bool
    let onSelect: (EditorTab) -> Void
    let onClose: (EditorTab) -> Void
    let onNew: () -> Void
    var newLabel = "New Card"
    let onBeside: (URL) -> Void
    var onMakeMain: ((URL) -> Void)? = nil
    var onInspector: (() -> Void)? = nil

    var body: some View {
        HStack(spacing: 0) {
            ScrollViewReader { scroll in
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 0) { ForEach(tabs) { tab in tabView(tab).id(tab.id) } }
                }
                .onChange(of: currentID) { id in
                    withAnimation(reduceMotion ? nil : .easeOut(duration: 0.16)) { scroll.scrollTo(id) }
                }
                .onAppear { scroll.scrollTo(currentID) }
            }
            HStack(spacing: 1) {
                if let url = tabs.first(where: { $0.id == currentID })?.url {
                    action("rectangle.split.2x1", "Open Beside") { onBeside(url) }
                }
                if let onInspector { action("sidebar.right", "Show or hide Preview and Board", onInspector) }
                action("plus", newLabel, onNew)
            }.padding(.horizontal, 4 * scale).fixedSize()
        }
        .frame(height: 34 * scale)
        .background(Color.secondary.opacity(0.055))
    }

    private func action(_ symbol: String, _ label: String, _ perform: @escaping () -> Void) -> some View {
        Button(action: perform) {
            Image(systemName: symbol).font(.system(size: 12 * scale)).frame(width: 24 * scale, height: 26 * scale).contentShape(Rectangle())
        }
        .buttonStyle(.plain).foregroundStyle(.secondary).help(label).accessibilityLabel(label)
    }

    private func tabView(_ tab: EditorTab) -> some View {
        let selected = tab.id == currentID
        return HStack(spacing: 3) {
            Button { onSelect(tab) } label: {
                Text(tab.title).font(.system(size: 12 * scale, weight: selected ? .semibold : .regular)).lineLimit(1)
                    .truncationMode(.tail).frame(maxWidth: 170 * scale, alignment: .leading)
                    .frame(height: 32 * scale).contentShape(Rectangle())
            }
            .buttonStyle(.plain).foregroundStyle(selected ? .primary : .secondary)
            .accessibilityAddTraits(selected ? .isSelected : [])
            if tabs.count > 1 || tab.url != nil {
                Button { onClose(tab) } label: {
                    Image(systemName: "xmark").font(.system(size: 9 * scale, weight: .medium)).frame(width: 16 * scale, height: 22 * scale)
                }.buttonStyle(.plain).foregroundStyle(.secondary).help("Close Tab")
            }
        }
        .padding(.leading, 11 * scale).padding(.trailing, 5 * scale).frame(height: 34 * scale)
        .background(selected ? Color.primary.opacity(0.055) : Color.clear)
        .overlay(alignment: .bottom) {
            if selected && focused { Rectangle().fill(Color.accentColor).frame(height: 2) }
        }
        .overlay(alignment: .trailing) { Divider().padding(.vertical, 7 * scale) }
        .contextMenu {
            if let url = tab.url {
                Button("Open Beside") { onBeside(url) }
                if let onMakeMain { Button("Move to Main Editor") { onMakeMain(url) } }
            }
            Button("Close Tab") { onClose(tab) }
        }
        .help(tab.url?.path ?? "Unsaved draft")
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
