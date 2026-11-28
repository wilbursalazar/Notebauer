@testable import NotebauerCore
import Foundation

var failures = 0
func check(_ condition: Bool, _ message: String, line: Int = #line) {
    if !condition { failures += 1; print("✗ line \(line): \(message)") }
}

let temp = FileManager.default.temporaryDirectory.appendingPathComponent("notebauer-theme-test-\(UUID().uuidString)", isDirectory: true)
InstalledThemes.folder = temp
defer { try? FileManager.default.removeItem(at: temp) }

// Every built-in theme exports to the shared format and passes the Library's readability rules.
for theme in ThemeCatalog.builtIn {
    guard let file = ThemeCatalog.file(for: theme.id) else { check(false, "\(theme.id) didn't export"); continue }
    let problems = file.problems(reservedIDs: [])
    check(problems.isEmpty, "\(theme.title) fails the Library rules: \(problems)")
    check(file.themeColors == theme.colors, "\(theme.title) changes when written as a file")
    let again = try! ThemeFile.decode(file.encoded())
    check(again == file, "\(theme.title) doesn't survive a round trip")
}
check(ThemeCatalog.file(for: "inkwell")?.id == "slate", "Slate exports under its visible name")
check(ThemeCatalog.file(for: "midnight")?.colors.background == "#0A0A0E", "Midnight stays exactly as it is")

// A good community theme.
let olive = """
{ "format": 1, "id": "olive-paper", "name": "Olive Paper", "author": "Someone", "description": "Warm paper, olive links",
  "version": "1.0.0", "license": "CC-BY-4.0", "appearance": "light",
  "colors": { "background": "#F3F0E6", "gradientEnd": "#ECE7DA", "text": "#2E2D22", "accent": "#5F6A1E", "onAccent": "#F7F5EE" } }
"""
let parsed = try! ThemeFile.decode(Data(olive.utf8))
check(parsed.problems().isEmpty, "olive-paper should pass: \(parsed.problems())")

// Problems are found and explained.
var bad = parsed
bad.id = "Bad ID"; bad.colors.text = "#ECE7DA"; bad.colors.accent = "red"; bad.license = "All rights reserved"; bad.version = "one"
let problems = bad.problems()
check(problems.contains { $0.contains("id") }, "bad id is reported")
check(problems.contains { $0.contains("accent") }, "bad colour is reported")
check(problems.contains { $0.contains("licence") }, "bad licence is reported")
check(problems.contains { $0.contains("version") }, "bad version is reported")
var faint = parsed; faint.colors.text = "#C8C4B8"
check(faint.problems().contains { $0.contains("Text is too faint") }, "faint text is reported")
var white = parsed; white.colors.background = "#FFFFFF"
check(white.problems().contains { $0.contains("pure white") }, "pure white is refused")
var darkMismatch = parsed; darkMismatch.appearance = "dark"
check(!darkMismatch.problems().isEmpty, "a light background can't claim to be dark")
var reserved = parsed; reserved.id = "midnight"
check(reserved.problems().contains { $0.contains("built-in") }, "built-in ids are reserved")
check((try? ThemeFile.decode(Data("{}".utf8))) == nil, "an empty file is refused")
check((try? ThemeFile.decode(Data(repeating: 32, count: 20_000))) == nil, "a huge file is refused")

// Installing makes it a real theme everywhere; removing takes it away.
check(ThemeCatalog.resolve("olive-paper") == "system", "not installed yet")
let installed = try! InstalledThemes.install(Data(olive.utf8))
check(installed.id == "olive-paper", "installed")
check(ThemeCatalog.resolve("olive-paper") == "olive-paper", "the stored choice resolves to the installed theme")
check(ThemeCatalog.colors(for: "olive-paper")?.accent == 0x5F6A1E, "its colours are used")
check(ThemeCatalog.light.contains { $0.id == "olive-paper" }, "it's listed with the light themes")
check(!ThemeCatalog.dark.contains { $0.id == "olive-paper" }, "and not with the dark ones")
check(ThemeCatalog.summary("olive-paper") == "Warm paper, olive links", "its description is shown")
check(ThemeCatalog.resolve("midnight") == "midnight" && ThemeCatalog.resolve("dark") == "midnight", "built-ins still resolve")
do { try InstalledThemes.install(Data(reserved.encoded())); check(false, "a reserved id must not install") } catch {}
try! InstalledThemes.remove("olive-paper")
check(ThemeCatalog.resolve("olive-paper") == "system", "removed themes fall back to System")

// The Library catalog and its links.
let catalogJSON = """
{ "format": 1, "updated": "2026-11-28",
  "themes": [ { "theme": \(olive), "file": "themes/olive-paper.notebauer-theme", "builtIn": false } ],
  "addons": [ { "id": "study", "name": "Study", "summary": "Spaced repetition", "status": "in-development" } ],
  "decks": [] }
"""
let catalog = try! CommunityLibrary.decode(Data(catalogJSON.utf8))
check(catalog.themes.first?.id == "olive-paper" && catalog.addons.first?.isAvailable == false, "catalog decodes")
check(CommunityLibrary.url(forLibraryPath: "themes/olive-paper.notebauer-theme")?.absoluteString
      == "https://raw.githubusercontent.com/wilbursalazar/notebauer-library/main/themes/olive-paper.notebauer-theme", "library files come from the library")
for path in ["../secret", "themes/../../x", "/etc/passwd", "https://evil.example/x", "themes//x", "a b", ""] {
    check(CommunityLibrary.url(forLibraryPath: path) == nil, "\(path) must be refused")
}
check(CommunityLibrary.request(from: URL(string: "notebauer://install?theme=olive-paper")!) == .theme("olive-paper"), "theme link")
check(CommunityLibrary.request(from: URL(string: "notebauer://install?addon=study")!) == .addon("study"), "add-on link")
check(CommunityLibrary.request(from: URL(string: "notebauer://install?deck=latin-verbs")!) == .deck("latin-verbs"), "deck link")
check(CommunityLibrary.request(from: URL(string: "notebauer://install?theme=../x")!) == nil, "bad ids are refused")
check(CommunityLibrary.request(from: URL(string: "notebauer://install?theme=a&addon=b")!) == nil, "one thing per link")
check(CommunityLibrary.request(from: URL(string: "https://install?theme=x")!) == nil, "only notebauer links")

if failures > 0 { print("✗ ThemeLibrary: \(failures) failed"); exit(1) }
print("✓ ThemeLibrary")
