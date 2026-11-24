import Foundation

/// Tab groups reference shared documents. A card can appear in as many groups as needed.
struct BesidePanes {
    struct Group: Identifiable {
        let id = UUID()
        var tabs: [UUID]
        var selected: UUID
    }

    private(set) var groups: [Group] = []

    private(set) var focused: UUID?

    mutating func focus(_ group: UUID?) {
        if group == nil || groups.contains(where: { $0.id == group }) { focused = group }
    }

    @discardableResult mutating func split(_ document: UUID, after source: UUID?) -> UUID {
        let group = Group(tabs: [document], selected: document)
        let index = groups.firstIndex { $0.id == source }.map { $0 + 1 } ?? 0
        groups.insert(group, at: index)
        focused = group.id
        return group.id
    }

    mutating func select(_ document: UUID, in group: UUID, replacing: Bool = false) {
        guard let i = groups.firstIndex(where: { $0.id == group }) else { return }
        if !groups[i].tabs.contains(document) {
            if replacing, let selected = groups[i].tabs.firstIndex(of: groups[i].selected) {
                groups[i].tabs[selected] = document
            } else {
                groups[i].tabs.append(document)
            }
        }
        focused = group
        groups[i].selected = document
    }

    mutating func close(_ document: UUID, in group: UUID) {
        guard let i = groups.firstIndex(where: { $0.id == group }),
              let j = groups[i].tabs.firstIndex(of: document) else { return }
        groups[i].tabs.remove(at: j)
        if groups[i].tabs.isEmpty {
            groups.remove(at: i)
            if focused == group { focused = i > 0 ? groups[i - 1].id : nil }
        }
        else if groups[i].selected == document { groups[i].selected = groups[i].tabs[min(j, groups[i].tabs.count - 1)] }
    }

    func contains(_ document: UUID) -> Bool { groups.contains { $0.tabs.contains(document) } }
}
