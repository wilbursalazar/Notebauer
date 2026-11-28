import SwiftUI
import AppKit
import UniformTypeIdentifiers

/// A little picture of a theme: its backdrop, two lines of text, a heading and its accent.
struct ThemeSwatch: View {
    let colors: ThemeColors
    var width: CGFloat = 64
    private func color(_ hex: UInt32) -> Color {
        Color(.sRGB, red: Double((hex >> 16) & 0xff) / 255, green: Double((hex >> 8) & 0xff) / 255, blue: Double(hex & 0xff) / 255)
    }
    var body: some View {
        let height = width * 0.62
        ZStack(alignment: .topLeading) {
            LinearGradient(colors: [color(colors.background), color(colors.gradientEnd)], startPoint: .topLeading, endPoint: .bottomTrailing)
            VStack(alignment: .leading, spacing: height * 0.09) {
                Capsule().fill(color(colors.heading ?? colors.text)).frame(width: width * 0.5, height: height * 0.11)
                Capsule().fill(color(colors.text).opacity(0.75)).frame(width: width * 0.7, height: height * 0.07)
                HStack(spacing: width * 0.04) {
                    Capsule().fill(color(colors.text).opacity(0.75)).frame(width: width * 0.3, height: height * 0.07)
                    Capsule().fill(color(colors.accent)).frame(width: width * 0.3, height: height * 0.07)
                }
            }
            .padding(width * 0.1)
        }
        .frame(width: width, height: height)
        .clipShape(RoundedRectangle(cornerRadius: 6))
        .overlay(RoundedRectangle(cornerRadius: 6).stroke(Color.primary.opacity(0.15)))
        .accessibilityHidden(true)
    }
}

/// Loads the Library's catalog for the Settings tabs.
@MainActor final class LibraryModel: ObservableObject {
    static let shared = LibraryModel()
    @Published var catalog: CommunityLibrary.Catalog?
    @Published var loading = false
    @Published var problem = ""
    @Published var installing: String?

    func load(force: Bool = false) async {
        if loading || (catalog != nil && !force) { return }
        loading = true; problem = ""
        do { catalog = try await CommunityLibrary.fetchCatalog() }
        catch { problem = "Couldn't reach the notebauer Library: \(error.localizedDescription)" }
        loading = false
    }

    func install(_ entry: CommunityLibrary.ThemeEntry) async -> Bool {
        installing = entry.id; problem = ""
        defer { installing = nil }
        do { try await CommunityLibrary.install(entry); return true }
        catch { problem = "Couldn't install \(entry.theme.name): \(error.localizedDescription)"; return false }
    }
}

/// Settings ▸ Themes: themes you've installed, the Library's themes, and sharing your own.
struct ThemesLibraryTab: View {
    @StateObject private var library = LibraryModel.shared
    @AppStorage("cardifyAppearance") private var appearance = AppearancePreference.system.rawValue
    @State private var version = 0
    @State private var message = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Button("Install from File…", action: installFromFile)
                Button("Export Current Theme…", action: exportCurrent)
                    .disabled(ThemeCatalog.file(for: appearance) == nil)
                    .help("Save the theme you're using as a file you can edit and share")
                Spacer()
                Button("Make a Theme") { NSWorkspace.shared.open(URL(string: "https://notebauer.com/theme-maker.html")!) }
                    .help("Design a theme on notebauer.com with live previews, then share it in the Library")
            }
            List {
                let installed = InstalledThemes.all
                Section("Installed") {
                    if installed.isEmpty {
                        Text("Themes you install appear here and in Settings ▸ General ▸ Appearance.").foregroundStyle(.secondary)
                    }
                    ForEach(installed, id: \.id) { theme in
                        row(theme, trailing: AnyView(HStack {
                            if ThemeCatalog.resolve(appearance) == theme.id { Text("In use").foregroundStyle(.secondary) }
                            else { Button("Use") { appearance = theme.id } }
                            Button("Remove") { remove(theme) }
                        }))
                    }
                }
                Section {
                    if let catalog = library.catalog {
                        ForEach(catalog.themes) { entry in
                            row(entry.theme, trailing: AnyView(libraryButton(entry)))
                        }
                    } else if library.loading {
                        HStack { ProgressView().controlSize(.small); Text("Loading the Library…").foregroundStyle(.secondary) }
                    }
                } header: {
                    HStack {
                        Text("notebauer Library")
                        Spacer()
                        Button("Refresh") { Task { await library.load(force: true) } }.buttonStyle(.link).font(.caption)
                        Button("Open Website") { NSWorkspace.shared.open(CommunityLibrary.website) }.buttonStyle(.link).font(.caption)
                    }
                }
            }
            .id(version)
            status
        }
        .task { await library.load() }
        .onReceive(NotificationCenter.default.publisher(for: InstalledThemes.didChange)) { _ in version += 1 }
    }

    @ViewBuilder private var status: some View {
        if !library.problem.isEmpty {
            Label(library.problem, systemImage: "exclamationmark.triangle").font(.caption).foregroundStyle(.orange).lineLimit(3)
        } else if !message.isEmpty {
            Text(message).font(.caption).foregroundStyle(.secondary).lineLimit(3)
        } else {
            Text("Anyone can share a theme: export one or make one on notebauer.com, then submit it to the Library.")
                .font(.caption).foregroundStyle(.secondary)
        }
    }

    private func row(_ theme: ThemeFile, trailing: AnyView) -> some View {
        HStack(spacing: 10) {
            if let colors = theme.themeColors { ThemeSwatch(colors: colors) }
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(theme.name).fontWeight(.medium)
                    Text(theme.isDark ? "Dark" : "Light").font(.caption2).padding(.horizontal, 5).padding(.vertical, 1)
                        .background(Color.primary.opacity(0.08), in: Capsule())
                }
                Text("by \(theme.author)").font(.caption).foregroundStyle(.secondary)
                if !theme.description.isEmpty { Text(theme.description).font(.caption).foregroundStyle(.secondary).lineLimit(2) }
            }
            Spacer()
            trailing
        }
        .padding(.vertical, 3)
    }

    @ViewBuilder private func libraryButton(_ entry: CommunityLibrary.ThemeEntry) -> some View {
        if entry.builtIn {
            Text("Included").foregroundStyle(.secondary)
        } else if library.installing == entry.id {
            ProgressView().controlSize(.small)
        } else if let installed = InstalledThemes.installed(entry.id), installed.version == entry.theme.version {
            Text("Installed").foregroundStyle(.secondary)
        } else {
            Button(InstalledThemes.isInstalled(entry.id) ? "Update" : "Install") {
                Task {
                    if await library.install(entry) { message = "Installed \(entry.theme.name). Choose it here or in Settings ▸ General ▸ Appearance." }
                }
            }
        }
    }

    private func remove(_ theme: ThemeFile) {
        do {
            if ThemeCatalog.resolve(appearance) == theme.id { appearance = AppearancePreference.system.rawValue }
            try InstalledThemes.remove(theme.id)
            message = "Moved \(theme.name) to the Trash."
        } catch { message = "Couldn't remove \(theme.name): \(error.localizedDescription)" }
    }

    private func installFromFile() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [UTType(filenameExtension: ThemeFile.fileExtension) ?? .json, .json]
        panel.allowsMultipleSelection = true
        panel.message = "Choose .notebauer-theme files to install"
        guard panel.runModal() == .OK else { return }
        var installed: [String] = [], problems: [String] = []
        for url in panel.urls {
            do { installed.append(try InstalledThemes.install(Data(contentsOf: url)).name) }
            catch { problems.append("\(url.lastPathComponent): \(error.localizedDescription)") }
        }
        message = installed.isEmpty ? "" : "Installed \(installed.joined(separator: ", "))."
        if !problems.isEmpty {
            let alert = NSAlert()
            alert.messageText = "Some themes couldn't be installed"
            alert.informativeText = problems.joined(separator: "\n\n")
            alert.runModal()
        }
    }

    private func exportCurrent() {
        guard var theme = ThemeCatalog.file(for: appearance) else { return }
        // A built-in theme becomes your own copy to change (it needs a new name and id to be shared).
        if ThemeCatalog.reservedIDs.contains(theme.id) {
            theme.id = "my-" + theme.id; theme.name = "My " + theme.name; theme.author = NSFullUserName()
            theme.license = "CC-BY-4.0"
        }
        // Your own accent colour, if you've picked one, goes into the file.
        if let accent = AppearancePreference.customAccentHex, let (r, g, b) = AppearancePreference.rgb(hex: accent) {
            theme.colors.accent = String(format: "#%02X%02X%02X", Int(round(r * 255)), Int(round(g * 255)), Int(round(b * 255)))
        }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = theme.filename
        panel.allowedContentTypes = [UTType(filenameExtension: ThemeFile.fileExtension) ?? .json]
        panel.message = "Edit it in Theme Maker on notebauer.com, or submit it to the Library as it is."
        guard panel.runModal() == .OK, let url = panel.url else { return }
        do {
            try theme.encoded().write(to: url, options: .atomic)
            let problems = theme.problems()
            message = problems.isEmpty ? "Saved \(url.lastPathComponent)." : "Saved \(url.lastPathComponent). Before sharing it: " + problems.joined(separator: " ")
        } catch { message = "Couldn't save the theme: \(error.localizedDescription)" }
    }
}

/// Settings ▸ Add-ons: official add-ons and shared decks from the Library.
struct AddonsLibraryTab: View {
    @StateObject private var library = LibraryModel.shared

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Add-ons are features made by notebauer that stay out of the way until you switch them on. Shared decks and themes come from anyone.")
                .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            List {
                Section("Included with notebauer") {
                    CardScannerSetting()
                }
                Section("Official add-ons") {
                    if let addons = library.catalog?.addons.filter({ addon in !NotebauerAddons.included.contains { $0.id == addon.id } }) {
                        if addons.isEmpty { Text("No add-ons yet.").foregroundStyle(.secondary) }
                        ForEach(addons) { addon in
                            HStack(alignment: .top) {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(addon.name).fontWeight(.medium)
                                    Text(addon.summary).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                                }
                                Spacer()
                                Text(addon.isAvailable ? "Included" : "In development")
                                    .font(.caption).padding(.horizontal, 6).padding(.vertical, 2)
                                    .background(Color.primary.opacity(0.08), in: Capsule())
                            }
                            .padding(.vertical, 3)
                        }
                    } else if library.loading {
                        HStack { ProgressView().controlSize(.small); Text("Loading the Library…").foregroundStyle(.secondary) }
                    }
                }
                Section("Shared decks") {
                    if let decks = library.catalog?.decks, !decks.isEmpty {
                        ForEach(decks) { deck in
                            VStack(alignment: .leading, spacing: 2) {
                                Text(deck.name).fontWeight(.medium)
                                Text("\(deck.cards) cards · by \(deck.author)").font(.caption).foregroundStyle(.secondary)
                            }
                        }
                        Text("Decks install once the Study add-on is ready.").font(.caption).foregroundStyle(.secondary)
                    } else if library.catalog != nil {
                        Text("Shared study decks arrive with the Study add-on.").foregroundStyle(.secondary)
                    }
                }
            }
            HStack {
                if !library.problem.isEmpty {
                    Label(library.problem, systemImage: "exclamationmark.triangle").font(.caption).foregroundStyle(.orange).lineLimit(2)
                }
                Spacer()
                Button("Open the Library Website") { NSWorkspace.shared.open(CommunityLibrary.website) }
            }
        }
        .task { await library.load() }
    }
}

/// Install buttons on notebauer.com open notebauer://install?… links; this answers them.
@MainActor enum LibraryInstaller {
    static func handle(_ url: URL) {
        guard let request = CommunityLibrary.request(from: url) else {
            alert("That Library link isn't one notebauer understands.", detail: url.absoluteString)
            return
        }
        Task {
            do {
                let catalog = try await CommunityLibrary.fetchCatalog()
                switch request {
                case .theme(let id):
                    guard let entry = catalog.themes.first(where: { $0.id == id }) else { throw CommunityLibrary.LibraryError.notFound(id) }
                    offer(entry)
                case .addon(let id):
                    guard let addon = catalog.addons.first(where: { $0.id == id }) else { throw CommunityLibrary.LibraryError.notFound(id) }
                    alert(addon.isAvailable ? "\(addon.name) is part of notebauer" : "\(addon.name) is still being made",
                          detail: addon.isAvailable ? "Switch it on in Settings ▸ Add-ons." : "It will arrive in a notebauer update, off until you switch it on.")
                case .deck(let id):
                    guard let deck = catalog.decks.first(where: { $0.id == id }) else { throw CommunityLibrary.LibraryError.notFound(id) }
                    alert("“\(deck.name)” needs the Study add-on", detail: "Shared decks can be installed once the Study add-on arrives in notebauer.")
                }
            } catch {
                alert("Couldn't open that from the Library", detail: error.localizedDescription)
            }
        }
    }

    private static func offer(_ entry: CommunityLibrary.ThemeEntry) {
        NSApp.activate(ignoringOtherApps: true)
        if entry.builtIn {
            alert("\(entry.theme.name) comes with notebauer", detail: "Choose it in Settings ▸ General ▸ Appearance.")
            return
        }
        let alert = NSAlert()
        alert.messageText = "Install the theme “\(entry.theme.name)”?"
        alert.informativeText = "By \(entry.theme.author) · \(entry.theme.isDark ? "dark" : "light") · licence \(entry.theme.license)\n\n\(entry.theme.description)"
        if let colors = entry.theme.themeColors {
            let host = NSHostingView(rootView: ThemeSwatch(colors: colors, width: 160).padding(4))
            host.frame = NSRect(x: 0, y: 0, width: 168, height: 108)
            alert.accessoryView = host
        }
        alert.addButton(withTitle: "Install and Use")
        alert.addButton(withTitle: "Install")
        alert.addButton(withTitle: "Cancel")
        let answer = alert.runModal()
        guard answer != .alertThirdButtonReturn else { return }
        Task {
            do {
                let theme = try await CommunityLibrary.install(entry)
                if answer == .alertFirstButtonReturn { UserDefaults.standard.set(theme.id, forKey: "cardifyAppearance") }
            } catch {
                self.alert("Couldn't install \(entry.theme.name)", detail: error.localizedDescription)
            }
        }
    }

    private static func alert(_ title: String, detail: String) {
        NSApp.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = detail
        alert.runModal()
    }
}

/// Settings ▸ Add-ons ▸ Card Scanner: the switch, and whether printed cards carry a scan code.
struct CardScannerSetting: View {
    @AppStorage(NotebauerAddons.cardScanner.key) private var enabled = false
    @AppStorage(CardScanCode.printKey) private var printCodes = true

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Toggle(isOn: $enabled) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(NotebauerAddons.cardScanner.name).fontWeight(.medium)
                    Text(NotebauerAddons.cardScanner.summary).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                }
            }
            .toggleStyle(.switch)
            if enabled {
                Toggle("Print a small scan code on cards", isOn: $printCodes)
                    .help("A faint 7 mm square in the bottom-right corner lets a photo find its card exactly, even after renaming")
                    .padding(.leading, 2)
                HStack {
                    Text("File ▸ Scan Cards with iPhone…").font(.caption).foregroundStyle(.secondary)
                    Spacer()
                    Button("Scan Cards Now") { CardScannerWindow.show() }
                }
            }
        }
        .padding(.vertical, 4)
    }
}
