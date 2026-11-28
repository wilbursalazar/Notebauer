import Foundation
import CryptoKit

/// At launch Notebauer reconnects each remembered draft to the file it came from. A draft that
/// differs from the file is written back only when the file is exactly as Notebauer last saved it:
/// then the difference is the person's unsaved work. If the file changed since (in another app,
/// through sync, or a restore), or the draft belongs to another card, writing the draft would
/// destroy the version on disk. Notebauer then opens the file as it is and keeps the draft aside.
enum DraftReattach {
    enum Decision: Equatable {
        /// Put the draft back over the file (it equals the file, or holds unsaved edits).
        case reattach
        /// Open the file as it is on disk; keep the draft separately.
        case keepDisk
    }

    /// A fingerprint of a file's bytes, remembered with the open file.
    static func digest(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    /// `lastSaved` is the digest of the file as Notebauer last saved or read it, or nil if it was
    /// remembered by an older Notebauer that kept no digests.
    static func decide(draft: String, disk: String, diskData: Data, lastSaved: String?) -> Decision {
        if Data(draft.utf8) == Data(disk.utf8) { return .reattach }
        if let lastSaved { return lastSaved == digest(diskData) ? .reattach : .keepDisk }
        // No digest to go on: trust the draft only when it is visibly the same card.
        let draftTitle = NoteEditing.title(in: draft)
        return !draftTitle.isEmpty && draftTitle == NoteEditing.title(in: disk) ? .reattach : .keepDisk
    }

    static var defaultFolder: URL {
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSHomeDirectory(), isDirectory: true).appendingPathComponent("Library/Application Support")
        return support.appendingPathComponent(Bundle.main.bundleIdentifier ?? "Notebauer", isDirectory: true)
            .appendingPathComponent("Recovered Drafts", isDirectory: true)
    }

    /// Saves a draft that could not be put back, named after its card and the time, never
    /// replacing an earlier one. Returns the new file.
    static func preserve(_ draft: String, for card: URL, in folder: URL = defaultFolder, now: Date = Date()) throws -> URL {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.dateFormat = "yyyy-MM-dd HHmm"
        let stem = card.deletingPathExtension().lastPathComponent + " (unsaved draft, " + format.string(from: now)
        var suffix = 1
        while true {
            let url = folder.appendingPathComponent(stem + (suffix == 1 ? "" : " \(suffix)") + ").md")
            do {
                try Data(draft.utf8).write(to: url, options: .withoutOverwriting)
                return url
            } catch let error as NSError where error.domain == NSCocoaErrorDomain && error.code == NSFileWriteFileExistsError {
                suffix += 1
            }
        }
    }

    // The remembered digests, stored as JSON {editor mode: digest}.
    static func digests(from json: String) -> [String: String] {
        (try? JSONSerialization.jsonObject(with: Data(json.utf8))) as? [String: String] ?? [:]
    }

    static func json(from snapshots: [String: Data]) -> String {
        let map = snapshots.mapValues(digest)
        guard let data = try? JSONSerialization.data(withJSONObject: map, options: .sortedKeys) else { return "" }
        return String(data: data, encoding: .utf8) ?? ""
    }
}
