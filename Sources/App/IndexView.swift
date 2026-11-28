import SwiftUI
import AppKit

/// The Index: every subject (index card) A–Z with the cards it leads to. One view, one printed
/// stack. Replaces the older Keyword Register; a leftover Register.md can be converted here.
struct IndexView: View {
    let subjects: [LibraryCard]
    let index: LibraryIndex
    /// Register.md lines waiting to become index cards (nil when there's nothing to convert).
    let conversion: NotebauerIndex.Conversion?
    let onOpen: (URL) -> Void
    let onNewSubject: () -> Void
    let onPrint: () -> Void
    let onPrintSubject: (LibraryCard) -> Void
    let onConvert: () -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""

    private var shown: [LibraryCard] {
        let q = query.trimmingCharacters(in: .whitespaces)
        guard !q.isEmpty else { return subjects }
        return subjects.filter { $0.title.localizedCaseInsensitiveContains(q) || $0.content.localizedCaseInsensitiveContains(q) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("Index").font(.title2.bold())
                Spacer()
                Button("New Subject…") { onNewSubject(); dismiss() }.help("Make an index card for a subject you want to find again")
                Button("Print Index", action: onPrint).disabled(subjects.isEmpty)
            }
            Text("Each subject is an index card listing the cards about it. Printed, every entry shows its card number, so the Index finds cards in the paper box too. Add a card to a subject by right-clicking it in the sidebar.")
                .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            if let conversion, !conversion.isEmpty {
                HStack(spacing: 8) {
                    Image(systemName: "arrow.triangle.2.circlepath").foregroundStyle(.orange)
                    Text("Register.md has \(conversion.creates.count + conversion.merges.count) keyword\(conversion.creates.count + conversion.merges.count == 1 ? "" : "s"). Turn them into index cards so everything lives in the Index.")
                        .font(.caption).fixedSize(horizontal: false, vertical: true)
                    Spacer()
                    Button("Review…", action: onConvert)
                }
                .padding(10).background(Color.orange.opacity(0.1), in: RoundedRectangle(cornerRadius: 8))
            }
            TextField("Filter subjects", text: $query).textFieldStyle(.roundedBorder)
            if subjects.isEmpty {
                Spacer()
                Text("No subjects yet. Choose New Subject…, or right-click a card and choose Add to Index….")
                    .font(.callout).foregroundStyle(.secondary).frame(maxWidth: .infinity)
                Spacer()
            } else {
                List(shown) { subject in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Button { onOpen(subject.url); dismiss() } label: {
                                Text(subject.title).font(.system(size: 13, weight: .semibold))
                            }.buttonStyle(.plain).help("Open this index card")
                            Spacer()
                            Text("\(NotebauerIndex.entries(of: subject).count)").font(.caption).foregroundStyle(.secondary)
                        }
                        entryChips(subject)
                    }
                    .padding(.vertical, 3)
                    .contextMenu {
                        Button("Open") { onOpen(subject.url); dismiss() }
                        Button("Print This Subject") { onPrintSubject(subject) }
                    }
                }
            }
            HStack { Spacer(); Button("Done") { dismiss() }.keyboardShortcut(.defaultAction) }
        }
        .padding(20).frame(width: 560, height: 520)
    }

    /// Each entry as a chip: the card's name and number; orange when the card can't be found.
    @ViewBuilder private func entryChips(_ subject: LibraryCard) -> some View {
        let links = NotebauerIndex.entries(of: subject)
        if !links.isEmpty {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 120), alignment: .leading)], alignment: .leading, spacing: 4) {
                ForEach(Array(links.enumerated()), id: \.offset) { _, link in
                    let card = index.resolve(link: link)
                    let number = NotebauerTypesetter.linkNumber(for: CardSyntax.WikiTarget(link).destination, in: index.linkNumbers)
                    Button { if let card { onOpen(card.url); dismiss() } } label: {
                        Text((card?.title ?? CardSyntax.WikiTarget(link).label) + (number.map { " (\($0))" } ?? ""))
                            .font(.system(size: 11)).lineLimit(1)
                            .padding(.horizontal, 6).padding(.vertical, 2)
                            .background((card == nil ? Color.orange : Color.accentColor).opacity(0.12), in: Capsule())
                    }
                    .buttonStyle(.plain)
                    .help(card == nil ? "No card matches “\(link)”" : "Open \(card!.title)")
                }
            }
        }
    }
}
