import SwiftUI

/// Card-level actions on the open card: changing its type (Promote), moving around the
/// numbered tree, as on the Mac.
extension PadWorkspace {
    /// Where a card would go as another type, and the ID it would get (for the question asked first).
    func relocationPreview(_ session: PadCardSession, to mode: NotebauerMode, parentID: String? = nil) -> (target: URL, id: String?)? {
        guard let root else { return nil }
        var id = CardMetadata.parse(session.text).id
        if mode == .zettel, id == nil {
            let existing = existingIDs()
            id = (try? parentID.map { try LuhmannIDs.branch(of: $0, existing: existing) }) ?? LuhmannIDs.nextTopLevel(existing: existing)
        }
        var title = NoteEditing.title(in: session.text).trimmingCharacters(in: .whitespaces)
        if title.isEmpty { title = session.title }
        guard let name = NotebauerVault.filename(mode: mode, id: id, title: title) else { return nil }
        let folder = root.appendingPathComponent(mode.folder, isDirectory: true)
        return (NotebauerVault.uniqueURL(in: folder, filename: name, excluding: session.url), id)
    }

    /// Makes the open card another type: it moves into that type's folder, gets the type's
    /// sections (and a Zettel its ID, under `parentID` when given), and links to it follow.
    func relocate(_ session: PadCardSession, to mode: NotebauerMode, parentID: String? = nil) {
        guard let root else { return }
        guard session.save(rename: false) else { return }
        let original = session.text
        var newText = mode.addingMissingSections(to: NotebauerFrontmatter.ensuringUID(in: original))
        var id = CardMetadata.parse(original).id
        do {
            if mode == .zettel && id == nil {
                let existing = existingIDs()
                let assigned = try parentID.map { try LuhmannIDs.branch(of: $0, existing: existing) } ?? LuhmannIDs.nextTopLevel(existing: existing)
                guard let updated = NoteEditing.addID(assigned, to: newText) else { status = "Couldn't add an ID to this card's metadata."; return }
                newText = updated; id = assigned
            }
            var title = NoteEditing.title(in: newText).trimmingCharacters(in: .whitespaces)
            if title.isEmpty {
                title = NotebauerVault.displayTitle(for: session.url, text: newText)
                if !title.isEmpty { newText = NoteEditing.setTitle(title, in: newText) }
            }
            guard let name = NotebauerVault.filename(mode: mode, id: id, title: title) else { status = "Give the card a title first: start it with a line like “# My idea”."; return }
            let folder = root.appendingPathComponent(mode.folder, isDirectory: true)
            let target = NotebauerVault.uniqueURL(in: folder, filename: name, excluding: session.url)
            var steps: [VaultChange.Step] = []
            if !FileManager.default.fileExists(atPath: folder.path) { steps.append(.makeFolder(folder.path)) }
            if !steps.isEmpty { try changes.apply(VaultChange(summary: "New folder “\(mode.folder)”", steps: steps)) }
            session.pauseAutosave()
            let updated = try mutations().relocate(session.url, text: newText, to: target, root: root, summary: "Make “\(title)” a \(mode.title) card")
            session.adopt(target, text: newText)
            for url in updated { self.session(for: url)?.reloadIfChangedOnDisk() }
            library.scan(folder: root.path)
            UserDefaults.standard.set(mode.rawValue, forKey: "kasterLastMode")
            status = "Now a \(mode.title) card: \(target.lastPathComponent)" + (updated.isEmpty ? "." : "; updated links in \(updated.count) card\(updated.count == 1 ? "" : "s").")
        } catch { status = "Couldn't move the card: \(error.localizedDescription)" }
    }

    /// ⌃↑ ⌃↓ ⌃← ⌃→: the parent, first child, or neighbouring card in the numbered tree.
    func navigateTree(_ direction: CardTree.Direction) {
        guard let path = openPath, let card = library.index.card(path: path) else { return }
        guard let next = CardTree(library.index.zettels).destination(from: card, direction: direction) else {
            status = "No card that way."; return
        }
        openPath = next.path
    }
}
