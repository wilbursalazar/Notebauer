import Foundation
import CryptoKit

/// Daily compressed copies of the vault, so nothing is ever unrecoverable. One zip per day per
/// vault in Application Support/<bundle id>/Snapshots/<vault name>-<hash>/, newest 30 kept.
/// Restoring never overwrites: the current vault is first set aside beside it.
struct VaultSnapshots {
    let root: URL
    let base: URL
    var keep = 30

    struct Snapshot: Identifiable, Equatable {
        let url: URL
        let date: Date
        let bytes: Int64
        var id: String { url.path }
    }

    static var defaultBase: URL {
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support")
        return support.appendingPathComponent(Bundle.main.bundleIdentifier ?? "Kaster", isDirectory: true)
            .appendingPathComponent("Snapshots", isDirectory: true)
    }

    init(root: URL, base: URL = VaultSnapshots.defaultBase, keep: Int = 30) {
        self.root = root.resolvingSymlinksInPath().standardizedFileURL
        self.base = base
        self.keep = keep
    }

    /// This vault's own folder: its name plus a short hash of its path, so two vaults never mix.
    var folder: URL {
        let digest = SHA256.hash(data: Data(root.path.utf8)).prefix(4).map { String(format: "%02x", $0) }.joined()
        return base.appendingPathComponent("\(root.lastPathComponent)-\(digest)", isDirectory: true)
    }

    private static let dayFormat: DateFormatter = {
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.dateFormat = "yyyy-MM-dd"
        return format
    }()
    static func name(for date: Date) -> String { "Vault \(dayFormat.string(from: date)).zip" }

    /// Snapshots, newest first.
    func list() -> [Snapshot] {
        let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: [.fileSizeKey])) ?? []
        return files.compactMap { url -> Snapshot? in
            let stem = url.deletingPathExtension().lastPathComponent
            guard url.pathExtension == "zip", stem.hasPrefix("Vault "), let date = Self.dayFormat.date(from: String(stem.dropFirst(6))) else { return nil }
            let size = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize).flatMap { $0 } ?? 0
            return Snapshot(url: url, date: date, bytes: Int64(size))
        }.sorted { $0.date > $1.date }
    }

    /// Whether today's snapshot is still to be taken.
    func isDue(now: Date = Date()) -> Bool {
        !FileManager.default.fileExists(atPath: folder.appendingPathComponent(Self.name(for: now)).path)
    }

    enum Outcome: Equatable { case taken(URL), notDue, failed(String) }

    /// Takes today's snapshot if there isn't one, then keeps only the newest `keep`.
    @discardableResult
    func takeIfDue(now: Date = Date()) -> Outcome {
        guard isDue(now: now) else { return .notDue }
        guard FileManager.default.fileExists(atPath: root.path) else { return .failed("The vault folder is missing.") }
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let destination = folder.appendingPathComponent(Self.name(for: now))
            let partial = folder.appendingPathComponent(".partial-" + UUID().uuidString + ".zip")
            // ditto keeps every file and folder exactly; written under a temporary name so a
            // half-written zip is never mistaken for a snapshot.
            let status = Self.ditto(["-c", "-k", "--sequesterRsrc", "--keepParent", root.path, partial.path])
            guard status == 0 else { try? FileManager.default.removeItem(at: partial); return .failed("Could not compress the vault (ditto \(status)).") }
            try FileManager.default.moveItem(at: partial, to: destination)
            prune()
            return .taken(destination)
        } catch {
            return .failed(error.localizedDescription)
        }
    }

    /// Removes all but the newest `keep` snapshots.
    func prune() {
        for old in list().dropFirst(keep) { try? FileManager.default.removeItem(at: old.url) }
    }

    /// Restores a snapshot in place of the vault. The current vault is moved aside first, to
    /// "<name> (before restore yyyy-MM-dd HH.mm)" in the same folder, and is returned.
    func restore(_ snapshot: Snapshot, now: Date = Date()) -> Result<URL, VaultSnapshotError> {
        let manager = FileManager.default
        let work = base.appendingPathComponent(".restore-" + UUID().uuidString, isDirectory: true)
        defer { try? manager.removeItem(at: work) }
        do {
            try manager.createDirectory(at: work, withIntermediateDirectories: true)
            guard Self.ditto(["-x", "-k", snapshot.url.path, work.path]) == 0 else { return .failure(.failed("The snapshot could not be unpacked.")) }
            let unpacked = work.appendingPathComponent(root.lastPathComponent, isDirectory: true)
            guard manager.fileExists(atPath: unpacked.path) else { return .failure(.failed("The snapshot doesn't contain this vault.")) }
            let stamp = DateFormatter(); stamp.locale = Locale(identifier: "en_US_POSIX"); stamp.dateFormat = "yyyy-MM-dd HH.mm"
            let aside = KasterVault.uniqueURL(in: root.deletingLastPathComponent(), filename: "\(root.lastPathComponent) (before restore \(stamp.string(from: now)))")
            if manager.fileExists(atPath: root.path) { try manager.moveItem(at: root, to: aside) }
            do { try manager.moveItem(at: unpacked, to: root) } catch {
                // Put the vault back exactly as it was.
                if manager.fileExists(atPath: aside.path) { try? manager.moveItem(at: aside, to: root) }
                throw error
            }
            return .success(aside)
        } catch {
            return .failure(.failed("Restore failed; your vault is unchanged. \(error.localizedDescription)"))
        }
    }

    private static func ditto(_ arguments: [String]) -> Int32 {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/ditto")
        process.arguments = arguments
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        do { try process.run() } catch { return -1 }
        process.waitUntilExit()
        return process.terminationStatus
    }
}

enum VaultSnapshotError: LocalizedError, Equatable {
    case failed(String)
    var errorDescription: String? { if case .failed(let message) = self { return message }; return nil }
}
