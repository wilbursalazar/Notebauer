import SwiftUI

/// Notebauer for iPad. Shares Notebauer's Core (cards, IDs, links, the safety journal, Typst) with the
/// Mac app; only the screens are iPad-specific.
@main
struct NotebauerPadApp: App {
    @StateObject private var vault = VaultAccess()
    var body: some Scene {
        WindowGroup {
            PadRootView()
                .environmentObject(vault)
        }
    }
}
