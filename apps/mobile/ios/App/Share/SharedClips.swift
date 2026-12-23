import Foundation

/// What was shared from other apps, waiting for Notebauer to make cards of it. The share sheet can't open the vault
/// (iOS gives that permission to the app alone), so each clip is a file in the folder the two of them share.
enum SharedClips {
    static let group = "group.com.notebauer.universal.preview"

    static func folder() throws -> URL {
        guard let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) else {
            throw CocoaError(.fileNoSuchFile)
        }
        let folder = container.appendingPathComponent("Shared", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder
    }

    static func add(_ clip: [String: Any]) throws {
        let data = try JSONSerialization.data(withJSONObject: clip)
        let name = String(format: "%013.0f-", Date().timeIntervalSince1970 * 1000) + UUID().uuidString + ".json"
        try data.write(to: folder().appendingPathComponent(name), options: .atomic)
    }

    /// Oldest first.
    static func waiting() throws -> [[String: String]] {
        // A build without the share sheet has no shared folder, and nothing waiting.
        guard FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) != nil else { return [] }
        let folder = try folder()
        return try FileManager.default.contentsOfDirectory(atPath: folder.path).filter { $0.hasSuffix(".json") }.sorted().compactMap { name in
            guard let text = try? String(contentsOf: folder.appendingPathComponent(name), encoding: .utf8) else { return nil }
            return ["id": name, "clip": text]
        }
    }

    static func remove(_ id: String) throws {
        guard !id.contains("/"), id.hasSuffix(".json") else { return }
        try FileManager.default.removeItem(at: folder().appendingPathComponent(id))
    }
}
