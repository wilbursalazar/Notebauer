import SwiftUI

/// The editor window's state, in focused groups instead of one long list of @State.
///
/// - `Panels`: which sheets and panes are showing. Changing one redraws the window, as it must.
/// - `EditorBookkeeping`: what the editor keeps track of but never draws (what each open file
///   held when last read or written, draft baselines, history flags, pending side saves). It's a
///   plain object SwiftUI doesn't watch, so updating it (every autosave did) redraws nothing.
///
/// The old names stay as properties of ContentView, so code reads as before.

/// Sheets and panes the window shows.
struct Panels {
    var zotero = false
    var register = false
    var bibliography = false
    var notes = false
    var outlineNotes = false
    var library = false
    var quickOpen = false
    var settings = false
    var migration = false
    var debateBrowser = false
    var print = false
}

/// What the editor tracks without drawing it. Main thread only.
final class EditorBookkeeping {
    /// The bytes each editor mode's file held when last read or written. Also remembered across
    /// launches (UserDefaults "kasterOpenFileDigests"), so a remembered draft is put back only
    /// over the file it was made from (see DraftReattach).
    var diskSnapshots: [String: Data] = [:] {
        didSet { if diskSnapshots != oldValue { EditorBookkeeping.lastSavedDigests = DraftReattach.json(from: diskSnapshots) } }
    }
    /// A new card's text as first shown, so an untouched new card isn't treated as a draft.
    var newDraftBaselines: [String: Data] = [:]
    var traversingHistory = false
    var suppressHistorySave = false
    var branchSaveFolders: [String: URL] = [:]
    var sideSaves: [UUID: Task<Void, Never>] = [:]
    var outlineLinkCompletion: ((String) -> Void)?
    /// The latest link-follow request; an older one that finishes late is ignored.
    var linkRequestID = UUID()

    static let digestsKey = "kasterOpenFileDigests"
    /// Written directly (not through @AppStorage), so saving doesn't redraw the window.
    static var lastSavedDigests: String {
        get { UserDefaults.standard.string(forKey: digestsKey) ?? "" }
        set { UserDefaults.standard.set(newValue, forKey: digestsKey) }
    }
}

extension ContentView {
    var showZotero: Bool { get { panels.zotero } nonmutating set { panels.zotero = newValue } }
    var showRegister: Bool { get { panels.register } nonmutating set { panels.register = newValue } }
    var showBibliography: Bool { get { panels.bibliography } nonmutating set { panels.bibliography = newValue } }
    var showNotes: Bool { get { panels.notes } nonmutating set { panels.notes = newValue } }
    var showOutlineNotes: Bool { get { panels.outlineNotes } nonmutating set { panels.outlineNotes = newValue } }
    var showLibrary: Bool { get { panels.library } nonmutating set { panels.library = newValue } }
    var showQuickOpen: Bool { get { panels.quickOpen } nonmutating set { panels.quickOpen = newValue } }
    var showSettings: Bool { get { panels.settings } nonmutating set { panels.settings = newValue } }
    var showMigration: Bool { get { panels.migration } nonmutating set { panels.migration = newValue } }
    var showPrintPanel: Bool { get { panels.print } nonmutating set { panels.print = newValue } }
    var showDebateBrowser: Bool { get { panels.debateBrowser } nonmutating set { panels.debateBrowser = newValue } }

    var diskSnapshots: [String: Data] { get { books.diskSnapshots } nonmutating set { books.diskSnapshots = newValue } }
    var newDraftBaselines: [String: Data] { get { books.newDraftBaselines } nonmutating set { books.newDraftBaselines = newValue } }
    var traversingHistory: Bool { get { books.traversingHistory } nonmutating set { books.traversingHistory = newValue } }
    var suppressHistorySave: Bool { get { books.suppressHistorySave } nonmutating set { books.suppressHistorySave = newValue } }
    var branchSaveFolders: [String: URL] { get { books.branchSaveFolders } nonmutating set { books.branchSaveFolders = newValue } }
    var sideSaves: [UUID: Task<Void, Never>] { get { books.sideSaves } nonmutating set { books.sideSaves = newValue } }
    var outlineLinkCompletion: ((String) -> Void)? { get { books.outlineLinkCompletion } nonmutating set { books.outlineLinkCompletion = newValue } }
    var linkRequestID: UUID { get { books.linkRequestID } nonmutating set { books.linkRequestID = newValue } }
    var openFileDigestsStore: String { EditorBookkeeping.lastSavedDigests }
}
