import Foundation
#if os(macOS)
import CoreServices
#endif

/// One change seen in a watched folder, the same on Mac and iPad.
struct FolderChange: Equatable {
    let path: String
    let isDirectory: Bool
    /// Folders appeared, vanished or moved, or the watcher lost track: rescan everything.
    let structural: Bool
}

/// Watches a folder for changes made outside Notebauer (Finder, Obsidian, another device through
/// iCloud) and reports them on the main thread. Stopping guarantees no report arrives afterwards.
protocol FolderWatching: AnyObject {
    func stop()
}

enum FolderWatch {
    /// The Mac uses FSEvents (fast, every file); iPad uses file coordination (NSFilePresenter),
    /// which also hears iCloud bringing in edits from the Mac.
    static func start(folder: String, onChange: @escaping ([FolderChange]) -> Void) -> FolderWatching? {
        #if os(macOS)
        return FSEventsWatcher(folder: folder, onChange: onChange)
        #else
        return PresenterWatcher(folder: folder, onChange: onChange)
        #endif
    }
}

#if os(macOS)
/// FSEvents with per-file events. Callbacks arrive on a private queue holding only a weak target;
/// stopping drains that queue, so no callback can outlive a closed window's store.
final class FSEventsWatcher: FolderWatching {
    private var stream: FSEventStreamRef?
    private let queue = DispatchQueue(label: "notebauer.library.watch", qos: .utility)
    private final class Target {
        let onChange: ([FolderChange]) -> Void
        init(_ onChange: @escaping ([FolderChange]) -> Void) { self.onChange = onChange }
    }
    private var target: Target?

    init?(folder: String, onChange: @escaping ([FolderChange]) -> Void) {
        let target = Target(onChange)
        self.target = target
        var context = FSEventStreamContext(version: 0, info: Unmanaged.passUnretained(target).toOpaque(), retain: nil, release: nil, copyDescription: nil)
        let callback: FSEventStreamCallback = { _, info, count, paths, flags, _ in
            guard let info else { return }
            let target = Unmanaged<Target>.fromOpaque(info).takeUnretainedValue()
            let list = Unmanaged<CFArray>.fromOpaque(paths).takeUnretainedValue() as? [String] ?? []
            let flagList = Array(UnsafeBufferPointer(start: flags, count: count))
            let changes = zip(list, flagList).map { path, flag -> FolderChange in
                let isDirectory = flag & UInt32(kFSEventStreamEventFlagItemIsDir) != 0
                let moved = flag & UInt32(kFSEventStreamEventFlagItemCreated | kFSEventStreamEventFlagItemRemoved | kFSEventStreamEventFlagItemRenamed) != 0
                let lost = flag & UInt32(kFSEventStreamEventFlagMustScanSubDirs | kFSEventStreamEventFlagRootChanged) != 0
                return FolderChange(path: path, isDirectory: isDirectory, structural: lost || (isDirectory && moved))
            }
            let report = target.onChange
            DispatchQueue.main.async { report(changes) }
        }
        let flags = UInt32(kFSEventStreamCreateFlagFileEvents | kFSEventStreamCreateFlagNoDefer | kFSEventStreamCreateFlagUseCFTypes)
        guard let created = FSEventStreamCreate(nil, callback, &context, [folder] as CFArray, FSEventStreamEventId(kFSEventStreamEventIdSinceNow), 0.3, flags) else { return nil }
        stream = created
        FSEventStreamSetDispatchQueue(created, queue)
        FSEventStreamStart(created)
    }

    func stop() {
        guard let stream else { return }
        FSEventStreamStop(stream); FSEventStreamInvalidate(stream)
        queue.sync {}   // let a callback already in progress finish first
        FSEventStreamRelease(stream)
        self.stream = nil
        target = nil
    }
    deinit { stop() }
}
#endif

/// File coordination: the system tells a registered presenter about changes inside its folder,
/// including ones iCloud downloads from another device. Builds on Mac too (checked by the tests),
/// though the Mac app uses FSEvents.
final class PresenterWatcher: NSObject, NSFilePresenter, FolderWatching {
    let presentedItemURL: URL?
    let presentedItemOperationQueue: OperationQueue = {
        let queue = OperationQueue(); queue.maxConcurrentOperationCount = 1; queue.qualityOfService = .utility
        return queue
    }()
    private let lock = NSLock()
    private var onChange: (([FolderChange]) -> Void)?

    init?(folder: String, onChange: @escaping ([FolderChange]) -> Void) {
        presentedItemURL = URL(fileURLWithPath: folder, isDirectory: true)
        self.onChange = onChange
        super.init()
        NSFileCoordinator.addFilePresenter(self)
    }

    func stop() {
        lock.lock(); let running = onChange != nil; onChange = nil; lock.unlock()
        guard running else { return }
        NSFileCoordinator.removeFilePresenter(self)
        presentedItemOperationQueue.waitUntilAllOperationsAreFinished()
    }
    deinit { stop() }

    private func report(_ change: FolderChange) {
        lock.lock(); let handler = onChange; lock.unlock()
        guard let handler else { return }
        DispatchQueue.main.async { handler([change]) }
    }
    private func isDirectory(_ url: URL) -> Bool { (try? url.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true }

    func presentedSubitemDidChange(at url: URL) {
        let directory = isDirectory(url)
        // A vanished item can't say what it was; a missing folder means rescan.
        let gone = !FileManager.default.fileExists(atPath: url.path)
        report(FolderChange(path: url.path, isDirectory: directory, structural: directory || (gone && url.pathExtension.isEmpty)))
    }
    func presentedSubitem(at oldURL: URL, didMoveTo newURL: URL) {
        report(FolderChange(path: newURL.path, isDirectory: isDirectory(newURL), structural: true))
    }
    func presentedSubitemDidAppear(at url: URL) {
        let directory = isDirectory(url)
        report(FolderChange(path: url.path, isDirectory: directory, structural: directory))
    }
    func accommodatePresentedSubitemDeletion(at url: URL, completionHandler: @escaping (Error?) -> Void) {
        report(FolderChange(path: url.path, isDirectory: url.pathExtension.isEmpty, structural: true))
        completionHandler(nil)
    }
    func presentedItemDidChange() {
        report(FolderChange(path: presentedItemURL?.path ?? "", isDirectory: true, structural: true))
    }
}
