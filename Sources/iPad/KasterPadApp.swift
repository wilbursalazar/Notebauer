import SwiftUI

/// Wordbauer for iPad. Shares Wordbauer's Core (cards, IDs, links, the safety journal, Typst) with the
/// Mac app; only the screens are iPad-specific.
@main
struct KasterPadApp: App {
    @StateObject private var vault = VaultAccess()
    var body: some Scene {
        WindowGroup {
            PadRootView()
                .environmentObject(vault)
        }
    }
}
