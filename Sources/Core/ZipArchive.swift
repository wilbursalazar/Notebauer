import Foundation
import Compression

/// Zip archives for backups and daily snapshots. The Mac uses ditto (as Notebauer always has); iPad,
/// which can't run tools, zips through file coordination and unzips with the reader below. Both
/// paths build and are tested on the Mac.
enum ZipArchive {
    enum Failure: Error { case failed(String) }

    /// Zips `folder` (as a top-level folder inside the archive) to `archive`.
    static func zip(_ folder: URL, to archive: URL) throws {
        #if os(macOS)
        guard ditto(["-c", "-k", "--sequesterRsrc", "--keepParent", folder.path, archive.path]) == 0 else { throw Failure.failed("Could not create the archive.") }
        #else
        try zipCoordinated(folder, to: archive)
        #endif
    }

    /// Unpacks `archive` into the folder `destination` (created if needed).
    static func unzip(_ archive: URL, into destination: URL) throws {
        #if os(macOS)
        try FileManager.default.createDirectory(at: destination, withIntermediateDirectories: true)
        guard ditto(["-x", "-k", archive.path, destination.path]) == 0 else { throw Failure.failed("The archive could not be unpacked.") }
        #else
        try ZipReader.extract(archive, into: destination)
        #endif
    }

    /// The system zips a folder when it is read "for uploading" (Mac and iPad).
    static func zipCoordinated(_ folder: URL, to archive: URL) throws {
        var coordinationError: NSError?
        var result: Result<Void, Error> = .failure(Failure.failed("Could not create the archive."))
        NSFileCoordinator().coordinate(readingItemAt: folder, options: .forUploading, error: &coordinationError) { zipped in
            result = Result { try FileManager.default.copyItem(at: zipped, to: archive) }
        }
        if let coordinationError { throw coordinationError }
        try result.get()
    }

    #if os(macOS)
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
    #endif
}

/// Reads zip archives (stored and deflated entries, as ditto and the system write them) using
/// the central directory. Skips macOS resource-fork entries (__MACOSX/) and refuses any entry
/// that would land outside the destination.
enum ZipReader {
    struct Entry: Equatable {
        let name: String
        let method: UInt16
        let compressedSize: Int
        let size: Int
        let localHeaderOffset: Int
        var isDirectory: Bool { name.hasSuffix("/") }
    }

    static func entries(_ data: Data) throws -> [Entry] {
        let bytes = [UInt8](data)
        func u16(_ i: Int) -> Int { Int(bytes[i]) | Int(bytes[i + 1]) << 8 }
        func u32(_ i: Int) -> Int { u16(i) | u16(i + 2) << 16 }
        // End of central directory: signature 0x06054b50, searched backwards past any comment.
        guard bytes.count >= 22 else { throw ZipArchive.Failure.failed("Not a zip archive.") }
        var end = bytes.count - 22
        while end >= 0 && !(bytes[end] == 0x50 && bytes[end + 1] == 0x4b && bytes[end + 2] == 0x05 && bytes[end + 3] == 0x06) { end -= 1 }
        guard end >= 0 else { throw ZipArchive.Failure.failed("Not a zip archive.") }
        let count = u16(end + 10)
        var at = u32(end + 16)
        var result: [Entry] = []
        for _ in 0..<count {
            guard at + 46 <= bytes.count, u32(at) == 0x02014b50 else { throw ZipArchive.Failure.failed("The archive is damaged.") }
            let nameLength = u16(at + 28), extraLength = u16(at + 30), commentLength = u16(at + 32)
            guard at + 46 + nameLength <= bytes.count else { throw ZipArchive.Failure.failed("The archive is damaged.") }
            let name = String(decoding: bytes[(at + 46)..<(at + 46 + nameLength)], as: UTF8.self)
            result.append(Entry(name: name, method: UInt16(u16(at + 10)), compressedSize: u32(at + 20), size: u32(at + 24), localHeaderOffset: u32(at + 42)))
            at += 46 + nameLength + extraLength + commentLength
        }
        return result
    }

    static func extract(_ archive: URL, into destination: URL) throws {
        let data = try Data(contentsOf: archive)
        let bytes = [UInt8](data)
        func u16(_ i: Int) -> Int { Int(bytes[i]) | Int(bytes[i + 1]) << 8 }
        let root = destination.standardizedFileURL
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        for entry in try entries(data) {
            if entry.name.hasPrefix("__MACOSX/") || entry.name.isEmpty { continue }
            let target = root.appendingPathComponent(entry.name).standardizedFileURL
            guard target.path.hasPrefix(root.path + "/") else { throw ZipArchive.Failure.failed("The archive has an unsafe path: \(entry.name)") }
            if entry.isDirectory {
                try FileManager.default.createDirectory(at: target, withIntermediateDirectories: true)
                continue
            }
            let header = entry.localHeaderOffset
            guard header + 30 <= bytes.count else { throw ZipArchive.Failure.failed("The archive is damaged.") }
            let start = header + 30 + u16(header + 26) + u16(header + 28)
            guard start + entry.compressedSize <= bytes.count else { throw ZipArchive.Failure.failed("The archive is damaged.") }
            let payload = Data(bytes[start..<(start + entry.compressedSize)])
            let contents: Data
            switch entry.method {
            case 0: contents = payload
            case 8: contents = try inflate(payload, size: entry.size)
            default: throw ZipArchive.Failure.failed("Unsupported compression in \(entry.name).")
            }
            try FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
            try contents.write(to: target, options: .withoutOverwriting)
        }
    }

    /// Raw deflate (what zip stores), via the Compression framework's zlib decoder.
    static func inflate(_ data: Data, size: Int) throws -> Data {
        if size == 0 { return Data() }
        var output = Data(count: size)
        let written = output.withUnsafeMutableBytes { out in
            data.withUnsafeBytes { input in
                compression_decode_buffer(out.bindMemory(to: UInt8.self).baseAddress!, size,
                                          input.bindMemory(to: UInt8.self).baseAddress!, data.count, nil, COMPRESSION_ZLIB)
            }
        }
        guard written == size else { throw ZipArchive.Failure.failed("A file in the archive could not be unpacked.") }
        return output
    }
}
