import SwiftUI

struct CardTreeView: View {
    @ObservedObject var library: LibraryStore
    let open: (URL) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var expanded = Set<String>()
    @State private var theme = ""

    var body: some View {
        let tree = CardTree(library.index.cards(in: .zettel))
        let themes = Set(tree.cards.compactMap { CardSyntax.firstTag(in: $0.content) }).sorted()
        VStack(alignment: .leading) {
            HStack {
                Text("Numbered cards").font(.title2)
                Spacer()
                Picker("Theme", selection: $theme) {
                    Text("All themes").tag("")
                    ForEach(themes, id: \.self) { Text("#" + $0).tag($0) }
                }.fixedSize()
                Button("Done") { dismiss() }
            }
            if tree.cards.isEmpty { Text("Numbered Luhmann cards appear here.").foregroundStyle(.secondary) }
            List {
                ForEach(rows(in: tree), id: \.card.path) { row in
                    let card = row.card
                    HStack {
                        if tree.children[card.path] != nil {
                            Button { if !expanded.insert(card.path).inserted { expanded.remove(card.path) } } label: {
                                Image(systemName: expanded.contains(card.path) || !theme.isEmpty ? "chevron.down" : "chevron.right")
                            }.buttonStyle(.plain).frame(width: 18).disabled(!theme.isEmpty)
                        } else { Color.clear.frame(width: 18) }
                        Button { open(card.url); dismiss() } label: {
                            HStack {
                                Text(card.cardID ?? "").monospacedDigit().foregroundStyle(.secondary)
                                Text(card.title)
                                Spacer()
                                if let tag = CardSyntax.firstTag(in: card.content), let i = themes.firstIndex(of: tag) {
                                    Circle().fill(Color(hue: Double(i % 13) / 13, saturation: 0.55, brightness: 0.8)).frame(width: 8,height: 8)
                                    Text("#" + tag).font(.caption)
                                }
                            }.contentShape(Rectangle())
                        }.buttonStyle(.plain)
                    }.padding(.leading, CGFloat(row.depth) * 17)
                }
            }
        }.padding().frame(minWidth: 560, minHeight: 400)
    }

    private func rows(in tree: CardTree) -> [(card: LibraryCard, depth: Int)] {
        func visit(_ parent: String, depth: Int) -> [(card: LibraryCard, depth: Int)] {
            (tree.children[parent] ?? []).flatMap { card -> [(card: LibraryCard, depth: Int)] in
                let below = !theme.isEmpty || expanded.contains(card.path) ? visit(card.path, depth: depth + 1) : []
                guard theme.isEmpty || !below.isEmpty || CardSyntax.firstTag(in: card.content) == theme else { return [] }
                return [(card, depth)] + below
            }
        }
        return visit("", depth: 0)
    }
}
