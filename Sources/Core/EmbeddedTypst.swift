import Foundation

/// Typst built into Kaster as a library, for iPad (which can't launch the typst program). The
/// library (KasterTypst, built from Rust with the same Typst version as the Mac's program) takes the
/// same job the Mac's program gets: main.typ in a folder, the bundled packages, Typst's own fonts.
/// Until the iPad build links it, it reports itself unavailable and Kaster says so plainly.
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
