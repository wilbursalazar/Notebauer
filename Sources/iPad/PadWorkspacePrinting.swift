import SwiftUI
import UIKit

/// Printing several cards on index cards, as on the Mac: each card in its own orientation. A
/// print job has one paper orientation, so a mixed batch prints as two jobs (landscape first).
extension PadWorkspace {
    func printCards(_ cards: [LibraryCard], label: String) {
        guard !cards.isEmpty else { status = "There are no cards to print here."; return }
        guard saveOpenCards() else { return }
        let ordered = cards.sorted { ($0.cardID ?? "~" + $0.title).localizedStandardCompare($1.cardID ?? "~" + $1.title) == .orderedAscending }
        let defaults = UserDefaults.standard
        let fontSize = defaults.object(forKey: "fontSize") as? Double ?? 9
        let dotGrid = defaults.bool(forKey: "dotGrid")
        let color = PrintColor.stored(defaults.string(forKey: "kasterPrintMode") ?? "")
        let index = library.index
        status = "Typesetting \(ordered.count == 1 ? "1 card" : "\(ordered.count) cards")…"
        Task.detached(priority: .userInitiated) {
            var groups: [(portrait: Bool, cards: [TypesetCard])] = [(false, []), (true, [])]
            for card in ordered {
                let content = (try? String(contentsOf: card.url, encoding: .utf8)) ?? card.content
                let prepared = NotebauerTypesetter.prepare(content, cardURL: card.url, links: false, linkNumbers: index.linkNumbers, linkTitles: index.linkTitles)
                groups[PadCardSession.isPortrait(content) ? 1 : 0].cards.append(prepared)
            }
            var jobs: [(Data, Bool)] = []
            var failure: String?
            for group in groups where !group.cards.isEmpty {
                switch NotebauerTypesetter.render(group.cards, layout: .card(portrait: group.portrait, fontSize: fontSize, dotGrid: dotGrid), engine: .typst, color: color) {
                case .success(let data): jobs.append((data, group.portrait))
                case .failure(let error): failure = error.localizedDescription
                }
            }
            await MainActor.run {
                if let failure { self.status = "Couldn't typeset the cards: \(failure)"; return }
                self.status = ""
                self.runPrintJobs(jobs, title: label.isEmpty ? (ordered.count == 1 ? ordered[0].title : "\(ordered.count) cards") : "Cards \(label)")
            }
        }
    }

    /// A numbered card and every card filed behind it, in order.
    func printBranch(of card: LibraryCard) {
        let branch = NotebauerSequence.branch(of: card, in: library.index.zettels)
        printCards(branch.isEmpty ? [card] : branch, label: "in branch \(card.cardID ?? card.title)")
    }

    private func runPrintJobs(_ jobs: [(Data, Bool)], title: String) {
        guard let (pdf, portrait) = jobs.first else { return }
        CardPrinter.print(pdf, title: title, portrait: portrait) { [weak self] done in
            guard let self, done else { return }
            if jobs.count == 1 { self.lastPrint = Date() }
            // The next orientation, once the first job is on its way.
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { self.runPrintJobs(Array(jobs.dropFirst()), title: title) }
        }
    }
}
