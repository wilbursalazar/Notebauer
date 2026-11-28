import Foundation

/// Typst built into Wordbauer as a library, for iPad (which can't launch the typst program). The
/// library (KasterTypst, built from Rust with the same Typst version as the Mac's program) takes the
/// same job the Mac's program gets: main.typ in a folder, the bundled packages, Typst's own fonts.
/// Until the iPad build links it, it reports itself unavailable and Wordbauer says so plainly.
enum EmbeddedTypst {
    #if canImport(KasterTypstFFI)
    static var isAvailable: Bool { true }
    #else
    static var isAvailable: Bool { false }
    #endif

    static func compile(job: URL, output: URL, packages: URL) -> (status: Int32, output: String) {
        #if canImport(KasterTypstFFI)
        return KasterTypstBridge.compile(root: job, main: "main.typ", output: output, packages: packages)
        #else
        return (-1, "Card previews need the built-in Typst library, which isn't in this build yet.")
        #endif
    }
}

#if canImport(KasterTypstFFI)
import KasterTypstFFI

/// Calls the Rust library (Native/KasterTypst) and writes the PDF where the Mac's program would.
enum KasterTypstBridge {
    static func compile(root: URL, main: String, output: URL, packages: URL) -> (status: Int32, output: String) {
        var pdf: UnsafeMutablePointer<UInt8>?
        var length = 0
        var message: UnsafeMutablePointer<CChar>?
        let status = kaster_typst_compile(root.path, main, packages.path, &pdf, &length, &message)
        defer {
            kaster_typst_free_bytes(pdf, length)
            kaster_typst_free_string(message)
        }
        if status == 0, let pdf {
            do { try Data(bytes: pdf, count: length).write(to: output, options: .atomic) }
            catch { return (1, "error: could not write the typeset card (\(error.localizedDescription))") }
            return (0, "")
        }
        return (status == 0 ? 1 : status, message.map { String(cString: $0) } ?? "error: Typst could not typeset this card.")
    }
}
#endif
