import Capacitor
import CryptoKit
import Security
import UIKit
import UniformTypeIdentifiers

/// The vault folder the person picked in Files, usually the iCloud Drive folder the Mac uses.
/// Access is kept between launches with a security-scoped bookmark, as in the Swift iPad app.
/// Every file operation is confined to the vault, coordinated with iCloud, and mirrors the
/// FileSystem interface in packages/core/src/fs.ts.
final class NotebauerVaultPlugin: CAPPlugin, CAPBridgedPlugin, UIDocumentPickerDelegate {
    let identifier = "NotebauerVaultPlugin"
    let jsName = "NotebauerVault"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "choose", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "restore", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "addonToken", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "addonSearch", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "fs", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openBook", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readRecovery", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "writeRecovery", returnType: CAPPluginReturnPromise),
    ]

    private static let bookmarkKey = "notebauerVaultBookmark"
    private static let metadataFiles: Set<String> = [".kaster-order", ".kaster-boards.json", ".kaster-reader.json", ".notebauer-maps.json"]
    /// The settings folder (snippets, add-ons), allowed as a path's first part as in core's checkPath.
    private static let configFolder = ".notebauer"
    private let queue = DispatchQueue(label: "com.notebauer.vault", qos: .userInitiated)
    /// Opening a folder and finding what is in it have their own queues: one file operation held up by iCloud
    /// must not keep the vault, or another one, from opening.
    private let opening = DispatchQueue(label: "com.notebauer.vault.opening", qos: .userInitiated)
    private let looking = DispatchQueue(label: "com.notebauer.vault.looking", qos: .userInitiated)
    /// Unsaved writing is kept even while a vault file is held up.
    private let keeping = DispatchQueue(label: "com.notebauer.vault.keeping", qos: .userInitiated)
    private struct Opened { var root: URL?; var scoped = false; var token = 0 }
    private let lock = NSLock()
    private var opened = Opened()
    private var state: Opened { lock.lock(); defer { lock.unlock() }; return opened }
    private var root: URL? { state.root }
    private var token: Int { state.token }
    private var pickerCall: CAPPluginCall?

    // MARK: Opening the vault

    @objc func choose(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.pickerCall == nil, let controller = self.bridge?.viewController else {
                call.reject("A vault folder is already being chosen.")
                return
            }
            self.pickerCall = call
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.folder], asCopy: false)
            picker.delegate = self
            picker.directoryURL = self.root
            controller.present(picker, animated: true)
        }
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard let call = pickerCall else { return }
        pickerCall = nil
        guard let url = urls.first else { call.resolve(["vault": NSNull()]); return }
        open(url, remember: true, call: call)
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        pickerCall?.resolve(["vault": NSNull()])
        pickerCall = nil
    }

    @objc func restore(_ call: CAPPluginCall) {
        #if DEBUG
        // Simulator testing: NOTEBAUER_VAULT=<folder in the app's Documents> opens it directly.
        if let name = ProcessInfo.processInfo.environment["NOTEBAUER_VAULT"],
           let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first {
            open(documents.appendingPathComponent(name, isDirectory: true), remember: false, call: call)
            return
        }
        #endif
        guard let data = UserDefaults.standard.data(forKey: Self.bookmarkKey) else {
            call.resolve(["vault": NSNull()])
            return
        }
        var stale = false
        guard let url = try? URL(resolvingBookmarkData: data, options: [], relativeTo: nil, bookmarkDataIsStale: &stale) else {
            call.reject("Choose your vault folder again.")
            return
        }
        open(url, remember: stale, call: call)
    }

    private func open(_ url: URL, remember: Bool, call: CAPPluginCall) {
        opening.async {
            let accessing = url.startAccessingSecurityScopedResource()
            var isFolder: ObjCBool = false
            guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isFolder), isFolder.boolValue else {
                if accessing { url.stopAccessingSecurityScopedResource() }
                call.reject("Notebauer couldn't open that folder. Choose it again.")
                return
            }
            if remember, let data = try? url.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil) {
                UserDefaults.standard.set(data, forKey: Self.bookmarkKey)
            }
            let before = self.state
            if before.scoped { before.root?.stopAccessingSecurityScopedResource() }
            let root = url.standardizedFileURL.resolvingSymlinksInPath()
            let now = Opened(root: root, scoped: accessing, token: before.token + 1)
            self.lock.lock(); self.opened = now; self.lock.unlock()
            call.resolve(["vault": ["token": now.token, "name": url.lastPathComponent, "location": root.steadyPath]])
        }
    }

    // MARK: File operations

    private struct Failure: Error {
        let message: String
        var code: String? = nil
    }

    @objc func addonToken(_ call: CAPPluginCall) {
        let wanted = call.getInt("token")
        guard let account = AddonAccount(rawValue: call.getString("id") ?? "") else {
            call.reject("Unknown account.")
            return
        }
        let value = call.getString("value")
        queue.async {
            guard let root = self.root, self.token == wanted else { return call.reject("The vault is no longer open.") }
            guard account.store(value, root: root) else { return call.reject("Check your token and unlock the device.") }
            call.resolve()
        }
    }

    @objc func addonSearch(_ call: CAPPluginCall) {
        let wanted = call.getInt("token") ?? -1
        let id = call.getString("id") ?? ""
        let query = call.getString("query") ?? ""
        Task {
            let request: URLRequest? = queue.sync {
                guard let root = self.root, self.token == wanted else { return nil }
                if let account = AddonAccount(rawValue: id), let url = account.endpoint(query) {
                    return account.request(url, root: root)
                }
                guard let url = AddonSearch.url(id: id, query: query) else { return nil }
                return URLRequest(url: url)
            }
            guard let request else {
                call.reject("Check the open vault, request and saved token in Add-ons.")
                return
            }
            do {
                let response = try await AddonSearch.fetch(request)
                guard queue.sync(execute: { self.token == wanted }) else {
                    call.reject("The vault is no longer open.")
                    return
                }
                call.resolve(["status": response.status, "contentType": response.type, "text": response.text])
            } catch {
                call.reject("Could not retrieve add-on data.")
            }
        }
    }

    @objc func fs(_ call: CAPPluginCall) {
        let op = call.getString("op") ?? ""
        let args = call.getArray("args") ?? []
        let wanted = call.getInt("token") ?? -1
        if ["readText", "readBytes"].contains(op), let root, let url = try? resolve(string(args, 0), in: root) {
            arrive(url, since: Date()) { here in
                if here { self.run(op, args, wanted, call, on: self.queue) }
                else { call.reject("“\(url.lastPathComponent)” is still downloading from iCloud. Try again in a moment.", "EWAITING") }
            }
            return
        }
        run(op, args, wanted, call, on: ["tree", "readTexts"].contains(op) ? looking : queue)
    }

    /// An EPUB in the vault, opened for the Reader; answers where its chapters are served (BookServer.swift).
    @objc func openBook(_ call: CAPPluginCall) {
        let wanted = call.getInt("token"), script = call.getString("script") ?? ""
        queue.async {
            guard let root = self.root, self.token == wanted else { return call.reject("The vault is no longer open.") }
            do {
                let url = try self.resolve(call.getString("id") ?? "", in: root)
                guard url.pathExtension.lowercased() == "epub" else { throw Failure(message: "This book can't be read.") }
                try self.inside(url, root: root)
                let data = try self.coordinate(reading: url) { try Data(contentsOf: $0) }
                call.resolve(["base": try BookServer.shared.open(data, script: script)])
            } catch { call.reject((error as? Failure)?.message ?? error.localizedDescription) }
        }
    }

    // MARK: iCloud

    private enum Presence { case here, stale, waiting }

    #if DEBUG
    /// The Simulator has no iCloud: files named "Cloud …" pretend to arrive this many seconds after launch.
    private static let pretend = ProcessInfo.processInfo.environment["NOTEBAUER_CLOUD_SECONDS"].flatMap(Double.init)
    private static let launched = Date()
    #endif

    private static func presence(of url: URL) -> Presence {
        #if DEBUG
        if let pretend, url.lastPathComponent.hasPrefix("Cloud "), Date().timeIntervalSince(launched) < pretend { return .waiting }
        #endif
        var url = url
        url.removeAllCachedResourceValues()
        guard let values = (try? url.resourceValues(forKeys: [.ubiquitousItemDownloadingStatusKey])),
              let status = values.ubiquitousItemDownloadingStatus else { return .here } // not in iCloud
        return status == .notDownloaded ? .waiting : status == .downloaded ? .stale : .here
    }

    /// Waits for a file iCloud hasn't brought yet without holding the queue, for at most 20 seconds.
    private func arrive(_ url: URL, since start: Date, _ done: @escaping (Bool) -> Void) {
        looking.async {
            guard Self.presence(of: url) == .waiting else { return done(true) }
            if Date().timeIntervalSince(start) > 20 { return done(false) }
            try? FileManager.default.startDownloadingUbiquitousItem(at: url)
            DispatchQueue.global(qos: .userInitiated).asyncAfter(deadline: .now() + 0.3) { self.arrive(url, since: start, done) }
        }
    }

    /// Folders iCloud hasn't listed on this device yet, already asked for (used on `looking` only).
    private var asked: Set<String> = []

    /// Every visible file and folder with its size and date, and whether it is on this device; nothing is opened.
    /// The file system marks what iCloud hasn't brought ("dataless"), which costs nothing to see; asking iCloud about
    /// each file took a millisecond apiece.
    private func tree(_ root: URL) throws -> [JSObject] {
        let files = FileManager.default
        let dataless: UInt32 = 0x4000_0000 // SF_DATALESS
        var found: [JSObject] = []
        func walk(_ folder: String, _ prefix: String) throws {
            for stored in try files.contentsOfDirectory(atPath: folder) {
                var name = stored
                // On older systems ".Name.md.icloud" stands for a Name.md that isn't here.
                let placeholder = name.hasPrefix(".") && name.hasSuffix(".icloud") && name.count > 8
                if placeholder { name = String(name.dropFirst().dropLast(".icloud".count)) }
                if name.hasPrefix(".") { continue }
                let path = prefix + name, place = folder + "/" + name
                let card = name.lowercased().hasSuffix(".md")
                if placeholder {
                    if card { try? files.startDownloadingUbiquitousItem(at: URL(fileURLWithPath: place)) }
                    found.append(["path": path, "kind": "file", "size": 0, "modifiedAt": NSNull(), "waiting": true])
                    continue
                }
                var info = stat()
                guard lstat(place, &info) == 0 else { continue }
                let type = info.st_mode & S_IFMT
                let kind = type == S_IFREG ? "file" : type == S_IFDIR ? "directory" : "other"
                var entry: JSObject = ["path": path, "kind": kind, "size": Int(info.st_size),
                                       "modifiedAt": Double(info.st_mtimespec.tv_sec) * 1000 + Double(info.st_mtimespec.tv_nsec) / 1_000_000]
                let marked = info.st_flags & dataless != 0
                if kind == "directory" {
                    if marked {
                        // Listing it would wait for iCloud: that wait happens elsewhere, once, and brings it here.
                        entry["waiting"] = true
                        if asked.insert(place).inserted {
                            DispatchQueue.global(qos: .utility).async { _ = try? files.contentsOfDirectory(atPath: place) }
                        }
                        found.append(entry)
                        continue
                    }
                    found.append(entry)
                    try? walk(place, path + "/")
                    continue
                }
                if kind == "file", Self.absent(place, marked: marked, empty: info.st_blocks == 0 && info.st_size > 0) {
                    entry["waiting"] = true
                    if card { try? files.startDownloadingUbiquitousItem(at: URL(fileURLWithPath: place)) }
                }
                found.append(entry)
            }
        }
        try walk(root.path, "")
        return found
    }

    /// A file with no contents here. One that merely takes no blocks may be small or compressed, so iCloud is asked.
    private static func absent(_ place: String, marked: Bool, empty: Bool) -> Bool {
        #if DEBUG
        if pretend != nil { return presence(of: URL(fileURLWithPath: place)) == .waiting }
        #endif
        return marked || (empty && presence(of: URL(fileURLWithPath: place)) == .waiting)
    }

    /// Texts of files already on this device; null for the rest. iCloud replaces files whole, so no coordination
    /// (which waits for downloads) is needed to read one.
    private func readTexts(_ args: JSArray, _ root: URL) throws -> [Any] {
        guard let paths = args.first as? [Any], paths.count <= 1000 else { throw Failure(message: "Invalid vault request.") }
        let cloud = FileManager.default.isUbiquitousItem(at: root)
        var checked: Set<String> = []
        return try paths.map { path -> Any in
            guard let path = path as? String else { throw Failure(message: "Invalid vault request.") }
            let url = try resolve(path, in: root)
            var info = stat()
            guard lstat(url.path, &info) == 0 else { return NSNull() }
            let folder = url.deletingLastPathComponent()
            if info.st_mode & S_IFMT == S_IFLNK { try inside(url, root: root) }
            else if checked.insert(folder.path).inserted { try inside(folder, root: root) }
            var entry: JSObject = [:]
            #if DEBUG
            let ask = cloud || Self.pretend != nil
            #else
            let ask = cloud
            #endif
            if ask {
                switch Self.presence(of: url) {
                case .waiting: return NSNull()
                case .stale: entry["stale"] = true
                case .here: break
                }
            }
            guard let data = try? Data(contentsOf: url) else { return NSNull() }
            entry["text"] = String(decoding: data, as: UTF8.self)
            return entry
        }
    }

    private func run(_ op: String, _ args: JSArray, _ wanted: Int, _ call: CAPPluginCall, on queue: DispatchQueue) {
        queue.async {
            do {
                let now = self.state
                guard let root = now.root, wanted == now.token else { throw Failure(message: "The vault is no longer open.") }
                switch op {
                case "tree": call.resolve(["value": try self.tree(root)])
                case "readTexts": call.resolve(["value": try self.readTexts(args, root)])
                default: call.resolve(["value": try self.perform(op, args, root: root)])
                }
            } catch let failure as Failure {
                call.reject(failure.message, failure.code)
            } catch {
                let missing = Self.isMissing(error)
                // Name the step and the vault path, so a refusal from iOS ("you don't have permission") says which file.
                let path = (args.first as? String).map { $0.isEmpty ? "the vault folder" : $0 } ?? ""
                let detail = (error as NSError).domain + " \((error as NSError).code)"
                call.reject(missing ? "The file does not exist." : "\(error.localizedDescription) [\(op) \(path); \(detail)]", missing ? "ENOENT" : nil)
            }
        }
    }

    private static func isMissing(_ error: Error) -> Bool {
        let error = error as NSError
        if error.domain == NSCocoaErrorDomain, [NSFileNoSuchFileError, NSFileReadNoSuchFileError].contains(error.code) { return true }
        if error.domain == NSPOSIXErrorDomain, error.code == Int(ENOENT) { return true }
        if let underlying = error.userInfo[NSUnderlyingErrorKey] as? Error { return isMissing(underlying) }
        return false
    }

    private func string(_ args: JSArray, _ index: Int) throws -> String {
        guard index < args.count, let value = args[index] as? String else { throw Failure(message: "Invalid vault request.") }
        return value
    }

    private func options(_ args: JSArray, _ index: Int) -> JSObject {
        index < args.count ? (args[index] as? JSObject ?? [:]) : [:]
    }

    /// The same rules as checkPath in core: visible parts only (or a final metadata file), no traversal.
    private func resolve(_ relative: String, in root: URL, allowRoot: Bool = false) throws -> URL {
        if allowRoot && relative.isEmpty { return root }
        let parts = relative.split(separator: "/", omittingEmptySubsequences: false).map(String.init)
        let visible = { (name: String) in !name.isEmpty && !name.hasPrefix(".") && name.rangeOfCharacter(from: CharacterSet(charactersIn: "\\:\0")) == nil }
        guard !relative.isEmpty, parts.enumerated().allSatisfy({ index, part in
            visible(part) || (index == parts.count - 1 && Self.metadataFiles.contains(part))
                || (index == 0 && part == Self.configFolder)
        }) else { throw Failure(message: "Invalid vault path.") }
        return parts.reduce(root) { $0.appendingPathComponent($1) }
    }

    /// Refuses a path whose symlinks lead outside the vault.
    private func inside(_ url: URL, root: URL) throws {
        let real = url.resolvingSymlinksInPath().path
        guard real == root.path || real.hasPrefix(root.path + "/") else { throw Failure(message: "Invalid vault path.") }
    }

    private func coordinate<T>(reading url: URL, _ body: (URL) throws -> T) throws -> T {
        var coordinationError: NSError?
        var result: Result<T, Error>?
        NSFileCoordinator().coordinate(readingItemAt: url, options: [], error: &coordinationError) { url in
            result = Result { try body(url) }
        }
        if let coordinationError { throw coordinationError }
        return try result!.get()
    }

    private func coordinate<T>(writing url: URL, options: NSFileCoordinator.WritingOptions = [], _ body: (URL) throws -> T) throws -> T {
        var coordinationError: NSError?
        var result: Result<T, Error>?
        NSFileCoordinator().coordinate(writingItemAt: url, options: options, error: &coordinationError) { url in
            result = Result { try body(url) }
        }
        if let coordinationError { throw coordinationError }
        return try result!.get()
    }

    private func kind(_ type: FileAttributeType?) -> String {
        type == .typeRegular ? "file" : type == .typeDirectory ? "directory" : "other"
    }

    private func perform(_ op: String, _ args: JSArray, root: URL) throws -> Any {
        let files = FileManager.default
        switch op {
        case "list":
            let url = try resolve(try string(args, 0), in: root, allowRoot: true)
            try inside(url, root: root)
            return try coordinate(reading: url) { url in
                try files.contentsOfDirectory(atPath: url.path).map { name -> JSObject in
                    let type = (try? files.attributesOfItem(atPath: url.appendingPathComponent(name).path))?[.type] as? FileAttributeType
                    return ["name": name, "kind": kind(type)]
                }
            }
        case "stat":
            let url = try resolve(try string(args, 0), in: root, allowRoot: true)
            guard let info = try? files.attributesOfItem(atPath: url.path) else { return NSNull() }
            var result: JSObject = [
                "kind": kind(info[.type] as? FileAttributeType),
                "size": (info[.size] as? NSNumber)?.doubleValue ?? 0,
                "modifiedAt": ((info[.modificationDate] as? Date)?.timeIntervalSince1970).map { $0 * 1000 } ?? NSNull(),
                "createdAt": ((info[.creationDate] as? Date)?.timeIntervalSince1970).map { $0 * 1000 } ?? NSNull(),
            ]
            if let device = info[.systemNumber] as? NSNumber, let inode = info[.systemFileNumber] as? NSNumber {
                result["identity"] = "\(device):\(inode)"
            }
            return result
        case "readText", "readBytes":
            let url = try resolve(try string(args, 0), in: root)
            try inside(url, root: root)
            let data = try coordinate(reading: url) { try Data(contentsOf: $0) }
            return op == "readText" ? String(decoding: data, as: UTF8.self) : data.base64EncodedString()
        case "writeText", "writeBytes":
            let url = try resolve(try string(args, 0), in: root)
            try inside(url.deletingLastPathComponent(), root: root)
            let value = try string(args, 1)
            guard let data = op == "writeText" ? value.data(using: .utf8) : Data(base64Encoded: value) else {
                throw Failure(message: "Invalid vault request.")
            }
            let settings = options(args, 2)
            let expected = settings["expected"] as? String
            let createOnly = settings["createOnly"] as? Bool ?? false
            try coordinate(writing: url, options: createOnly ? [] : .forReplacing) { url in
                if createOnly {
                    if (try? files.attributesOfItem(atPath: url.path)) != nil {
                        throw Failure(message: "\(url.lastPathComponent) already exists.")
                    }
                    try data.write(to: url, options: [.withoutOverwriting])
                    return
                }
                if let expected {
                    let current = String(decoding: try Data(contentsOf: url), as: UTF8.self)
                    guard current == expected else {
                        throw Failure(message: "This card changed on disk. Copy your edits before reopening it.")
                    }
                }
                try data.write(to: url, options: [.atomic])
            }
            return NSNull()
        case "mkdir":
            let url = try resolve(try string(args, 0), in: root)
            try coordinate(writing: url) { try files.createDirectory(at: $0, withIntermediateDirectories: true) }
            return NSNull()
        case "rename":
            let source = try resolve(try string(args, 0), in: root)
            let target = try resolve(try string(args, 1), in: root)
            try inside(source, root: root)
            try inside(target.deletingLastPathComponent(), root: root)
            var coordinationError: NSError?
            var failure: Error?
            // Apple's pattern for a coordinated move: the same coordinator announces it (willMoveTo)
            // and reports it (didMoveTo). Reporting through a different coordinator made Foundation
            // throw inside iCloud folders (_isValidUbiquityAttribute), which ended the app.
            let coordinator = NSFileCoordinator()
            coordinator.coordinate(writingItemAt: source, options: .forMoving, writingItemAt: target, options: .forReplacing, error: &coordinationError) { from, to in
                coordinator.item(at: from, willMoveTo: to)
                // rename(2), like Node: a case-only rename of the same file works.
                if Darwin.rename(from.path, to.path) != 0 {
                    failure = NSError(domain: NSPOSIXErrorDomain, code: Int(errno))
                } else {
                    coordinator.item(at: from, didMoveTo: to)
                }
            }
            if let coordinationError { throw coordinationError }
            if let failure { throw failure }
            return NSNull()
        case "remove":
            let url = try resolve(try string(args, 0), in: root)
            try coordinate(writing: url, options: .forDeleting) { try files.removeItem(at: $0) }
            return NSNull()
        case "trash":
            let url = try resolve(try string(args, 0), in: root)
            try inside(url, root: root)
            // FileManager.trashItem coordinates the move itself (Files' Recently Deleted, iCloud's too). Wrapped in
            // our own .forDeleting coordination it waited on that lock forever, and every file call queued behind it
            // (12 Dec, iPad Simulator: Move to Trash did nothing and the next card opened empty).
            do {
                try files.trashItem(at: url, resultingItemURL: nil)
            } catch {
                throw Failure(message: "Trash is not available for this folder.")
            }
            return NSNull()
        default:
            throw Failure(message: "Unknown file operation.")
        }
    }

    // MARK: Recovery drafts, kept in the app's own storage

    private func recoveryFile(_ key: String) throws -> URL {
        guard key.count == 64, key.allSatisfy({ $0.isHexDigit && !$0.isUppercase }) else { throw Failure(message: "Invalid draft key.") }
        let folder = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            .appendingPathComponent("recovery", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder.appendingPathComponent("\(key).json")
    }

    @objc func readRecovery(_ call: CAPPluginCall) {
        keeping.async {
            do {
                let url = try self.recoveryFile(call.getString("key") ?? "")
                guard let data = try? Data(contentsOf: url) else { call.resolve(["text": NSNull()]); return }
                call.resolve(["text": String(decoding: data, as: UTF8.self)])
            } catch let failure as Failure { call.reject(failure.message) } catch { call.reject(error.localizedDescription) }
        }
    }

    @objc func writeRecovery(_ call: CAPPluginCall) {
        keeping.async {
            do {
                let url = try self.recoveryFile(call.getString("key") ?? "")
                if let text = call.getString("text") {
                    try Data(text.utf8).write(to: url, options: [.atomic, .completeFileProtection])
                } else {
                    try? FileManager.default.removeItem(at: url)
                }
                call.resolve()
            } catch let failure as Failure { call.reject(failure.message) } catch { call.reject(error.localizedDescription) }
        }
    }
}

// Build requests locally. The web view cannot supply a destination, headers or credentials.
private final class AddonSearch: NSObject, URLSessionTaskDelegate {
    static func url(id: String, query: String) -> URL? {
        guard !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, query.utf16.count <= 300,
              let term = query.addingPercentEncoding(withAllowedCharacters: .alphanumerics) else { return nil }
        switch id {
        case "wikipedia":
            return URL(string: "https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&generator=search&gsrnamespace=0&gsrlimit=10&prop=extracts&exintro=1&explaintext=1&exchars=1200&exlimit=10&gsrsearch=" + term)
        case "open-library":
            return URL(string: "https://openlibrary.org/search.json?limit=10&fields=key,title,author_name,first_publish_year&q=" + term)
        default:
            return nil
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
        completionHandler(nil)
    }

    static func fetch(_ request: URLRequest) async throws -> (status: Int, type: String, text: String) {
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.urlCache = nil
        config.timeoutIntervalForResource = 15
        config.httpAdditionalHeaders = ["User-Agent": "Notebauer-Addons/2 (https://notebauer.com)"]
        let session = URLSession(configuration: config, delegate: AddonSearch(), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        let (bytes, response) = try await session.bytes(for: request)
        let limit = 2 * 1024 * 1024
        guard let http = response as? HTTPURLResponse, !(300..<400).contains(http.statusCode),
              http.expectedContentLength <= limit else { throw URLError(.badServerResponse) }
        var body = Data()
        for try await byte in bytes {
            guard body.count < limit else { throw URLError(.dataLengthExceedsMaximum) }
            body.append(byte)
        }
        guard let text = String(data: body, encoding: .utf8) else { throw URLError(.cannotDecodeContentData) }
        return (http.statusCode, http.mimeType ?? "", text)
    }
}

private enum AddonAccount: String {
    case readwise, instapaper, notion = "notion-excel"

    func endpoint(_ query: String) -> URL? {
        switch self {
        case .readwise:
            guard query.utf8.count <= 8192, let cursor = query.addingPercentEncoding(withAllowedCharacters: .alphanumerics) else { return nil }
            return URL(string: "https://readwise.io/api/v2/export/" + (cursor.isEmpty ? "" : "?pageCursor=" + cursor))
        case .instapaper:
            guard query.range(of: #"\Asince=[1-9][0-9]{0,10}&limit=25&offset=[0-9]{1,10}\z"#, options: .regularExpression) != nil else { return nil }
            return URL(string: "https://www.instapaper.com/api/2/bookmarks?" + query)
        case .notion:
            guard let uuid = UUID(uuidString: query), uuid.uuidString.lowercased() == query else { return nil }
            return URL(string: "https://api.notion.com/v1/pages/" + query + "/markdown")
        }
    }

    private func item(_ root: URL) -> [String: Any] {
        let scope = Data(SHA256.hash(data: Data(root.steadyPath.utf8))).base64EncodedString()
        return [kSecClass as String: kSecClassGenericPassword,
                kSecAttrService as String: "com.notebauer.addon." + rawValue,
                kSecAttrAccount as String: scope]
    }

    func store(_ value: String?, root: URL) -> Bool {
        var key = item(root)
        guard let value else {
            let status = SecItemDelete(key as CFDictionary)
            return status == errSecSuccess || status == errSecItemNotFound
        }
        guard value.range(of: #"\A[A-Za-z0-9._~+/-]{1,512}={0,2}\z"#, options: .regularExpression) != nil else { return false }
        let data = Data(value.utf8)
        let status = SecItemUpdate(key as CFDictionary, [kSecValueData: data] as CFDictionary)
        if status != errSecItemNotFound { return status == errSecSuccess }
        key[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        key[kSecValueData as String] = data
        return SecItemAdd(key as CFDictionary, nil) == errSecSuccess
    }

    func request(_ url: URL, root: URL) -> URLRequest? {
        var key = item(root)
        key[kSecReturnData as String] = true
        var result: CFTypeRef?
        guard SecItemCopyMatching(key as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data, let value = String(data: data, encoding: .utf8) else { return nil }
        var request = URLRequest(url: url)
        request.setValue((self == .readwise ? "Token " : "Bearer ") + value, forHTTPHeaderField: "Authorization")
        if self == .notion { request.setValue("2026-12-01", forHTTPHeaderField: "Notion-Version") }
        return request
    }
}

extension URL {
    /// Where a vault is, for filing what this device remembers about it (File History, unsaved words, goals, account keys).
    /// iOS moves the app's own folder at every update, so a vault inside it is named from that folder, not by its whole path.
    fileprivate var steadyPath: String {
        let home = URL(fileURLWithPath: NSHomeDirectory(), isDirectory: true).standardizedFileURL.resolvingSymlinksInPath().path + "/"
        return path.hasPrefix(home) ? "app:/" + path.dropFirst(home.count) : path
    }
}
