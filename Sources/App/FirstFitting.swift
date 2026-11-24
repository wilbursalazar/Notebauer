import SwiftUI

/// Shows the first of several layouts that fits the available width, like `ViewThatFits`, but
/// builds only that one.
///
/// `ViewThatFits` builds and measures every candidate whenever anything around it lays out
/// again. On the card ribbon, with its menus and pickers, that took 0.3–0.6 s each time a card
/// opened. This view remembers how wide each layout needs to be (per `key`, which names whatever
/// changes those widths), so after the first measurement it builds one layout, and tries another
/// only when the width or the key changes.
///
/// Layouts are numbered from widest (0) to narrowest (`count - 1`); the last one is used when
/// nothing fits, at whatever width is available.
struct FirstFitting<Content: View>: View {
    let count: Int
    var key: String = ""
    @ViewBuilder let content: (Int) -> Content

    @State private var available: CGFloat = 0
    @State private var needs: [String: CGFloat] = [:]

    private func slot(_ index: Int) -> String { "\(key)#\(index)" }

    /// The first layout known to fit, or not measured yet (it's tried, measured, and passed over
    /// if it turns out too wide).
    private var choice: Int {
        let last = max(count - 1, 0)
        return (0..<last).first { index in needs[slot(index)].map { $0 <= available + 0.5 } ?? true } ?? last
    }

    var body: some View {
        let index = choice
        NaturalWidthLayout(report: { natural, width in
            // Sizing passes that place it at no width at all say nothing about the space it has.
            guard width >= 1 else { return }
            DispatchQueue.main.async {
                if abs(available - width) > 0.5 { available = width }
                if index < count - 1, abs((needs[slot(index)] ?? -1) - natural) > 0.5 { needs[slot(index)] = natural }
            }
        }) {
            content(index)
        }
        .frame(minWidth: 0, maxWidth: .infinity, alignment: .leading)
        .clipped()
    }
}

/// Takes all the width it's offered, lays out its one view in it, and reports that view's natural
/// (ideal) width along with the offered width. (Reporting the view's own width instead made the
/// two chase each other, redrawing forever.)
private struct NaturalWidthLayout: Layout {
    let report: (_ natural: CGFloat, _ width: CGFloat) -> Void

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let size = subviews.first?.sizeThatFits(proposal) ?? .zero
        guard let width = proposal.width, width.isFinite else { return size }
        return CGSize(width: width, height: size.height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard let child = subviews.first else { return }
        let natural = child.sizeThatFits(ProposedViewSize(width: nil, height: bounds.height)).width
        report(natural, bounds.width)
        child.place(at: bounds.origin, proposal: ProposedViewSize(bounds.size))
    }
}
