import SwiftUI
import AppKit
import PDFKit

extension ContentView {
    // MARK: Tabs, status and pane chrome

    // White writing surfaces on the system themes; Charcoal and Slate keep their backdrop.
    var paneBackground: Color {
        AppearancePreference.foreground(for: storedAppearance) == nil ? Color(nsColor: .textBackgroundColor) : Color.clear
    }
    var currentCardTypeName: String {
        switch cardMode {
        case "habits": return "Habit"
        case "todos": return "To Do"
        case "outline": return "Outline"
        default: return showDebate ? "Debate" : "Research"
        }
    }
    var isAutosaved: Bool {
        fileURL != nil && Data(currentDraftContents().utf8) == Data((currentDraftSnapshot() ?? currentDraftInitial()).utf8)
    }
    var statusLocation: String {
        if let card = library.card(for: fileURL) {
            let folder = (card.path as NSString).deletingLastPathComponent
            return folder.isEmpty ? URL(fileURLWithPath: library.loadedFolder).lastPathComponent : folder.replacingOccurrences(of: "/", with: " › ")
        }
        if let fileURL { return fileURL.deletingLastPathComponent().lastPathComponent }
        return "Draft"
    }
    var editorTabs: [EditorTab] {
        var tabs = openTabs.filter { FileManager.default.fileExists(atPath: $0.path) }.map { url -> EditorTab in
            let isCurrent = fileURL.map(NotebauerPathList.key) == NotebauerPathList.key(url)
            return EditorTab(url: url, title: isCurrent ? currentCardTitle : (library.card(for: url)?.title ?? url.deletingPathExtension().lastPathComponent))
        }
        if fileURL == nil { tabs.append(EditorTab(url: nil, title: currentCardTitle)) }
        return tabs
    }
    func rememberTab(_ url: URL?) {
        guard let url else { return }
        let key = NotebauerPathList.key(url)
        if !openTabs.contains(where: { NotebauerPathList.key($0) == key }) { openTabs.append(url) }
    }
    func closeTab(_ tab: EditorTab) {
        guard let url = tab.url else { if let last = openTabs.last { _ = loadFile(last) }; return }
        let key = NotebauerPathList.key(url)
        let isCurrent = fileURL.map(NotebauerPathList.key) == key
        guard let index = openTabs.firstIndex(where: { NotebauerPathList.key($0) == key }) else { return }
        if isCurrent {
            let remaining = openTabs.enumerated().filter { $0.offset != index }.map(\.element)
            if let next = remaining.indices.contains(max(0, index - 1)) ? remaining[max(0, index - 1)] : remaining.first {
                guard loadFile(next) else { return }
            } else {
                guard flushExistingDraft() else { return }
                newCard()
                guard fileURL == nil else { return }
            }
        }
        openTabs.removeAll { NotebauerPathList.key($0) == key }
    }

    // MARK: Library and card list: one button

    /// Library and card list → card list only → neither (just the writing) → both again.
    func cycleSidebars() {
        withAnimation(NotebauerMotion.pane) {
            if showLibraryPane && showNotesSidebar { showLibraryPane = false }
            else if showNotesSidebar { showNotesSidebar = false }
            else { showLibraryPane = true; showNotesSidebar = true }
        }
    }
    var sidebarCycleIcon: String {
        if showLibraryPane && showNotesSidebar { return "sidebar.left" }
        if showNotesSidebar { return "sidebar.squares.left" }
        return showLibraryPane ? "sidebar.left" : "rectangle"
    }
    var sidebarCycleHelp: String {
        if showLibraryPane && showNotesSidebar { return "Hide the Library (keep the card list)" }
        if showNotesSidebar { return "Hide the card list too (just the writing)" }
        return "Show the Library and the card list"
    }
}
