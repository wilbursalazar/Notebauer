import SwiftUI
import PDFKit

struct DiagramEditor: View {
    @State var diagram: CardDiagram
    let settings: BoardPrintSettings
    let insert: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @StateObject private var preview = TypesetPreview()

    var body: some View {
        VStack(alignment: .leading) {
            Picker("Diagram", selection: Binding(get: { diagram.kind }, set: { diagram = CardDiagram($0) })) {
                ForEach(CardDiagram.Kind.allCases, id: \.self) { Text($0.rawValue).tag($0) }
            }
            HStack(alignment: .top) {
                ScrollView {
                    VStack(alignment: .leading) {
                        ForEach(diagram.values.indices, id: \.self) { i in
                            if diagram.labels.indices.contains(i) {
                                Text(diagram.labels[i]).font(.caption)
                                TextField(diagram.labels[i], text: Binding(get: { diagram.values.indices.contains(i) ? diagram.values[i] : "" },
                                    set: { if diagram.values.indices.contains(i) { diagram.values[i] = $0 } }), axis: .vertical)
                            }
                        }
                        if diagram.kind == .flowchart || diagram.kind == .timeline {
                            HStack {
                                Button("Add") { diagram.values.append("") }
                                Button("Remove Last") { diagram.values.removeLast() }.disabled(diagram.values.count < 2)
                            }
                        }
                    }
                }
                if let pdf = preview.cardPDF, let doc = PDFDocument(data: pdf), let page = doc.page(at: 0) {
                    VStack {
                        Image(nsImage: page.thumbnail(of: CGSize(width: 640,height: 640), for: .mediaBox)).resizable().scaledToFit()
                        if doc.pageCount > 1 { Text("\(doc.pageCount) printed cards").font(.caption) }
                    }.frame(width: 280)
                } else { Text(preview.error ?? "Preparing preview…").frame(width: 280) }
            }
            HStack { Spacer(); Button("Cancel") { dismiss() }; Button("Apply") { insert(diagram.markdown); dismiss() }.keyboardShortcut(.defaultAction) }
        }.padding().frame(width: 600,height: 385)
        .task(id: diagram) {
            try? await Task.sleep(nanoseconds: 180_000_000)
            guard !Task.isCancelled else { return }
            preview.request(.init(text: diagram.markdown, cardURL: nil, portrait: settings.portrait, fontSize: settings.size, dotGrid: settings.dots,
                                  engine: .typst, wantsDocument: false, color: settings.color))
        }
    }
}
