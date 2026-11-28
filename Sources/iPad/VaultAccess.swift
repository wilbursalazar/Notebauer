import SwiftUI
import UniformTypeIdentifiers

/// The vault folder the person picked (usually the same iCloud Drive folder the Mac uses).
/// iPad apps may only use folders the person chose; access is kept between launches with a
/// security-scoped bookmark. Cards iCloud hasn't downloaded yet are requested on open.
@MainActor
final class VaultAccess: ObservableObject {
    @Published private(set) var root: URL?
    @Published private(set) var problem = ""
    private let key = "kasterPadVaultBookmark"

    init() {
        #if DEBUG
        // Testing in the Simulator: NOTEBAUER_PAD_VAULT=<folder in the app's Documents> opens it directly.
        // Without it, a "Test Vault" there (scripts/build-ipad.sh vault) opens when no folder was chosen.
        if let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first {
            let name = ProcessInfo.processInfo.environment["NOTEBAUER_PAD_VAULT"]
                ?? (UserDefaults.standard.data(forKey: key) == nil ? "Test Vault" : "")
            let folder = documents.appendingPathComponent(name, isDirectory: true)
            if !name.isEmpty, FileManager.default.fileExists(atPath: folder.path) { root = folder; return }
        }
        #endif
        restore()
    }

    var path: String { root?.path ?? "" }

    func choose(_ url: URL) {
        guard url.startAccessingSecurityScopedResource() else { problem = "Notebauer couldn't open that folder."; return }
        root?.stopAccessingSecurityScopedResource()
        save(url)
        root = url
        problem = ""
        ICloudDownloads.request(in: url)
    }

    private func restore() {
        guard let data = UserDefaults.standard.data(forKey: key) else { return }
        var stale = false
        guard let url = try? URL(resolvingBookmarkData: data, options: [], relativeTo: nil, bookmarkDataIsStale: &stale),
              url.startAccessingSecurityScopedResource() else { problem = "Choose your vault folder again."; return }
        if stale { save(url) }
        root = url
        ICloudDownloads.request(in: url)
    }

    private func save(_ url: URL) {
        if let data = try? url.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil) {
            UserDefaults.standard.set(data, forKey: key)
        }
    }
}

/// On iPad, a file iCloud hasn't downloaded yet is a hidden placeholder (".Name.md.icloud").
/// Ask iCloud for every card in the vault so the library can read them.
enum ICloudDownloads {
    static func request(in root: URL) {
        DispatchQueue.global(qos: .utility).async {
            let fm = FileManager.default
            guard let walker = fm.enumerator(at: root, includingPropertiesForKeys: nil, options: [.skipsPackageDescendants]) else { return }
            for case let url as URL in walker {
                let name = url.lastPathComponent
                guard name.hasPrefix("."), name.hasSuffix(".icloud") else { continue }
                let real = url.deletingLastPathComponent().appendingPathComponent(String(name.dropFirst().dropLast(".icloud".count)))
                try? fm.startDownloadingUbiquitousItem(at: real)
            }
        }
    }
}
