@testable import NotebauerApp
import AppKit
import SwiftUI

// Renders Settings ▸ Themes and Settings ▸ Add-ons off-screen with a sample Library catalogue.
// With NOTEBAUER_SNAPSHOT_DIR set, also writes PNGs to look at.
@MainActor func render<V: View>(_ view: V, size: CGSize, name: String) -> NSBitmapImageRep {
    let host = NSHostingView(rootView: view.frame(width: size.width, height: size.height).background(Color(white: 0.95)))
    host.frame = CGRect(origin: .zero, size: size)
    host.appearance = NSAppearance(named: .aqua)
    let window = NSWindow(contentRect: host.frame, styleMask: .borderless, backing: .buffered, defer: false)
    window.contentView = host
    host.layoutSubtreeIfNeeded()
    RunLoop.main.run(until: Date().addingTimeInterval(0.3))
    let rep = host.bitmapImageRepForCachingDisplay(in: host.bounds)!
    host.cacheDisplay(in: host.bounds, to: rep)
    if let dir = ProcessInfo.processInfo.environment["NOTEBAUER_SNAPSHOT_DIR"] {
        try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: dir).appendingPathComponent(name + ".png"))
    }
    return rep
}

let sample = """
{ "format": 1, "id": "olive-paper", "name": "Olive Paper", "author": "Someone", "description": "Warm paper with olive links",
  "version": "1.0.0", "license": "CC-BY-4.0", "appearance": "light",
  "colors": { "background": "#F3F0E6", "gradientEnd": "#ECE7DA", "text": "#2E2D22", "accent": "#5F6A1E", "onAccent": "#F7F5EE" } }
"""
let midnight = String(data: try! ThemeCatalog.file(for: "midnight")!.encoded(), encoding: .utf8)!
let catalogJSON = """
{ "format": 1, "updated": "2026-11-28",
  "themes": [ { "theme": \(midnight), "file": "themes/built-in/midnight.notebauer-theme", "builtIn": true },
              { "theme": \(sample), "file": "themes/olive-paper.notebauer-theme", "builtIn": false } ],
  "addons": [ { "id": "study", "name": "Study", "summary": "Spaced repetition with decks and two-sided cards.", "status": "in-development" } ],
  "decks": [] }
"""

MainActor.assumeIsolated {
    _ = NSApplication.shared
    let temp = FileManager.default.temporaryDirectory.appendingPathComponent("notebauer-library-snapshot-\(UUID().uuidString)")
    InstalledThemes.folder = temp
    defer { try? FileManager.default.removeItem(at: temp) }
    var installed = try! ThemeFile.decode(Data(sample.utf8)); installed.id = "olive-copy"; installed.name = "Olive Copy"
    try! InstalledThemes.install(installed.encoded())
    LibraryModel.shared.catalog = try! CommunityLibrary.decode(Data(catalogJSON.utf8))
    for (name, view) in [("themes", AnyView(ThemesLibraryTab())), ("addons", AnyView(AddonsLibraryTab()))] {
        let rep = render(view.padding(20), size: CGSize(width: 600, height: 460), name: "library-" + name)
        precondition(rep.pixelsWide > 0)
    }
    print("Library settings: Themes and Add-ons tabs render")
}
