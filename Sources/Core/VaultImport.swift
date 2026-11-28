import Foundation

/// Files dragged in from Finder. Notes (.md, .markdown, .txt) are moved into the vault as cards;
/// PDFs and images are moved into the vault's Attachments folder so a card can link to them.
/// Everything else (and folders) is left where it is. The whole drop is one vault change, so an
/// interruption is finished or undone like any other move.
enum VaultImport {
    static let attachmentsFolder = "Attachments"
    static let noteExtensions: Set<String> = ["md", "markdown", "txt"]
    static let attachmentExtensions: Set<String> = ["pdf", "epub", "png", "jpg", "jpeg", "gif", "heic", "tif", "tiff", "webp", "svg"]

    enum Kind: Equatable { case note, attachment, folder, unsupported }

    static func kind(of url: URL) -> Kind {
        var directory: ObjCBool = false
        if url.hasDirectoryPath || (FileManager.default.fileExists(atPath: url.path, isDirectory: &directory) && directory.boolValue) {
            // A folder comes in whole (an app or package bundle doesn't).
            return ["app", "bundle", "pkg", "framework"].contains(url.pathExtension.lowercased()) ? .unsupported : .folder
        }
        let ext = url.pathExtension.lowercased()
        if noteExtensions.contains(ext) { return .note }
        if attachmentExtensions.contains(ext) { return .attachment }
        return .unsupported
    }

    struct Item: Equatable {
        let from: URL
        let to: URL
        let kind: Kind
    }

    struct Plan: Equatable {
        var change: VaultChange
        var items: [Item]
        /// Names of dropped things that were left where they were.
        var skipped: [String]
        var notes: [Item] { items.filter { $0.kind == .note } }
        var attachments: [Item] { items.filter { $0.kind == .attachment } }

        /// "Moved 2 notes and 1 attachment into Wordbauer." plus anything left out.
        var message: String {
            func count(_ n: Int, _ word: String) -> String { "\(n) \(word)\(n == 1 ? "" : "s")" }
            var parts: [String] = []
            if !notes.isEmpty { parts.append(count(notes.count, "note")) }
            if !attachments.isEmpty { parts.append(count(attachments.count, "attachment")) }
            let folders = items.filter { $0.kind == .folder }.count
            if folders > 0 { parts.append(count(folders, "folder")) }
            var text = parts.isEmpty ? "" : "Moved \(parts.joined(separator: ", ")) into Wordbauer."
            if !skipped.isEmpty {
                let names = skipped.prefix(3).joined(separator: ", ") + (skipped.count > 3 ? "…" : "")
                text += (text.isEmpty ? "" : " ") + "Left in place (only notes, folders, PDFs and images can be dropped in): \(names)."
            }
            return text
        }
    }

    /// Plans moving `urls` in: notes into `folder`, attachments into `root`/Attachments. Files
    /// already inside the vault are not part of this (the sidebar moves those). A name already
    /// taken gets " 2", " 3"… before its extension. `.txt` notes become `.md` cards.
    static func plan(_ urls: [URL], into folder: URL, root: URL,
                     exists: (URL) -> Bool = { FileManager.default.fileExists(atPath: $0.path) }) -> Plan {
        let root = root.resolvingSymlinksInPath().standardizedFileURL
        let attachments = root.appendingPathComponent(attachmentsFolder, isDirectory: true)
        var steps: [VaultChange.Step] = []
        var items: [Item] = []
        var skipped: [String] = []
        var taken = Set<String>()
        var madeAttachments = false
        for url in urls {
            let source = url.standardizedFileURL
            let kind = kind(of: source)
            guard kind != .unsupported, !isInside(source, root) else {
                if kind == .unsupported { skipped.append(source.lastPathComponent) }
                continue
            }
            if kind == .folder {
                // The folder moves in whole, with what's inside it, as a folder of the destination.
                let destination = free(source.lastPathComponent, "", in: folder.standardizedFileURL, taken: taken, exists: exists)
                taken.insert(destination.path.lowercased())
                steps.append(.move(source.path, destination.path))
                items.append(Item(from: source, to: destination, kind: kind))
                continue
            }
            let base = source.deletingPathExtension().lastPathComponent
            let ext = kind == .note ? "md" : source.pathExtension
            let destinationFolder = kind == .note ? folder.standardizedFileURL : attachments
            if kind == .attachment && !madeAttachments && !exists(attachments) {
                steps.append(.makeFolder(attachments.path)); madeAttachments = true
            }
            let destination = free(base, ext, in: destinationFolder, taken: taken, exists: exists)
            taken.insert(destination.path.lowercased())
            steps.append(.move(source.path, destination.path))
            items.append(Item(from: source, to: destination, kind: kind))
        }
        let summary = items.count == 1 ? "Move “\(items[0].from.lastPathComponent)” into Wordbauer" : "Move \(items.count) files into Wordbauer"
        return Plan(change: VaultChange(summary: summary, steps: steps), items: items, skipped: skipped)
    }

    /// Copies PDFs and EPUBs from anywhere (Desktop, Apple Books, Calibre) into Attachments,
    /// leaving the originals where they are. Returns the change and where each copy goes.
    static func copyReadables(_ urls: [URL], root: URL,
                              exists: (URL) -> Bool = { FileManager.default.fileExists(atPath: $0.path) }) throws -> (change: VaultChange, copies: [URL]) {
        let root = root.resolvingSymlinksInPath().standardizedFileURL
        let attachments = root.appendingPathComponent(attachmentsFolder, isDirectory: true)
        var steps: [VaultChange.Step] = []
        if !exists(attachments) { steps.append(.makeFolder(attachments.path)) }
        var copies: [URL] = [], taken = Set<String>()
        for url in urls where ReaderLinks.isReadable(url.path) {
            let base = url.deletingPathExtension().lastPathComponent, ext = url.pathExtension
            var destination = attachments.appendingPathComponent(url.lastPathComponent)
            var n = 2
            while exists(destination) || taken.contains(destination.path.lowercased()) {
                destination = attachments.appendingPathComponent("\(base) \(n).\(ext)"); n += 1
            }
            taken.insert(destination.path.lowercased())
            steps.append(.write(destination.path, try Data(contentsOf: url)))
            copies.append(destination)
        }
        let summary = copies.count == 1 ? "Add “\(copies[0].lastPathComponent)”" : "Add \(copies.count) files"
        return (VaultChange(summary: summary, steps: steps), copies)
    }

    static func isInside(_ url: URL, _ root: URL) -> Bool {
        let path = url.resolvingSymlinksInPath().standardizedFileURL.path
        return path == root.path || path.hasPrefix(root.path.hasSuffix("/") ? root.path : root.path + "/")
    }

    private static func free(_ base: String, _ ext: String, in folder: URL, taken: Set<String>, exists: (URL) -> Bool) -> URL {
        var n = 1
        while true {
            let name = (n == 1 ? base : "\(base) \(n)") + (ext.isEmpty ? "" : "." + ext)
            let candidate = folder.appendingPathComponent(name)
            if !taken.contains(candidate.path.lowercased()) && !exists(candidate) { return candidate }
            n += 1
        }
    }

    /// The Markdown inserted into a card for a moved attachment: `[report.pdf](../Attachments/report.pdf)`,
    /// relative to the card's folder (spaces percent-encoded so the link stays one token).
    static func link(to attachment: URL, from card: URL?, root: URL) -> String {
        let root = root.resolvingSymlinksInPath().standardizedFileURL
        let target = attachment.standardizedFileURL.pathComponents
        let base = (card?.resolvingSymlinksInPath().standardizedFileURL.deletingLastPathComponent() ?? root).pathComponents
        var common = 0
        while common < base.count, common < target.count - 1, target[common] == base[common] { common += 1 }
        let relative = Array(repeating: "..", count: base.count - common) + target[common...]
        let path = relative.joined(separator: "/")
        let encoded = path.addingPercentEncoding(withAllowedCharacters: linkPathCharacters) ?? path
        let label = attachment.lastPathComponent.replacingOccurrences(of: "]", with: "\\]")
        return "[\(label)](\(encoded))"
    }

    private static let linkPathCharacters: CharacterSet = {
        var set = CharacterSet.urlPathAllowed
        set.remove(charactersIn: "()#?")
        return set
    }()
}
