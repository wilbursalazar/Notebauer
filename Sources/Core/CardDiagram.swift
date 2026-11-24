import Foundation

/// The editable field values travel with the printable Typst block in ordinary Markdown.
struct CardDiagram: Codable, Equatable {
    enum Kind: String, Codable, CaseIterable { case flowchart = "Flowchart", timeline = "Timeline", quadrants = "Cartesian plane", venn = "Venn diagram" }
    var kind: Kind
    var values: [String]
    init(_ kind: Kind) {
        self.kind = kind
        values = Array(repeating: "", count: kind == .quadrants ? 4 : 3)
    }
    var labels: [String] {
        switch kind {
        case .flowchart: return values.indices.map { "Step \($0 + 1)" }
        case .timeline: return values.indices.map { "Milestone \($0 + 1)" }
        case .quadrants: return ["Top left", "Top right", "Bottom left", "Bottom right"]
        case .venn: return ["Left circle", "Overlap", "Right circle"]
        }
    }
    var markdown: String {
        let entries = zip(values, labels).map { value, label -> String in
            let text = value.isEmpty ? label : value
            return "\"" + text.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"")
                .replacingOccurrences(of: "\n", with: "\\n").replacingOccurrences(of: "\r", with: "") + "\""
        }
        let drawing: String
        switch kind {
        case .flowchart:
            let steps = entries.map { "align(center, box(stroke: 0.6pt, radius: 3pt, inset: 4pt, text(\($0))))" }
            drawing = "#stack(dir: ttb, spacing: 2pt, " + steps.joined(separator: ", align(center, [↓]), ") + ")"
        case .timeline:
            let events = entries.enumerated().map { index, item in
                let start = index == 0 ? 12 : 0
                let end = index == entries.count - 1 ? 12 : 24
                let line = "place(top + left, line(start: (7pt, \(start)pt), end: (7pt, \(end)pt), stroke: 0.7pt))"
                let dot = "place(center + horizon, circle(radius: 2.4pt, fill: black, stroke: none))"
                return "box(width: 14pt, height: 24pt, { \(line); \(dot) }), text(\(item))"
            }
            drawing = "#grid(columns: (14pt, 1fr), column-gutter: 5pt, align: horizon, " + events.joined(separator: ", ") + ")"
        case .quadrants:
            drawing = "#grid(columns: (1fr, 1fr), inset: 5pt, align: center + horizon, grid.vline(x: 1), grid.hline(y: 1), " +
                entries.map { "block(height: 0.52in, align(horizon, text(\($0))))" }.joined(separator: ", ") + ")"
        case .venn:
            drawing = """
            #align(center, block(width: 2.3in, height: 1.45in, {
              place(top + left, circle(radius: 0.72in, stroke: 0.65pt))
              place(top + right, circle(radius: 0.72in, stroke: 0.65pt))
              place(horizon + left, dx: 0.06in, box(width: 0.75in, align(center, text(\(entries[0])))))
              place(horizon + center, box(width: 0.48in, align(center, text(\(entries[1])))))
              place(horizon + right, dx: -0.06in, box(width: 0.75in, align(center, text(\(entries[2])))))
            }))
            """
        }
        let data = (try? JSONEncoder().encode(self)) ?? Data()
        return "~~~typst\n// kaster-diagram " + data.base64EncodedString() + "\n" + drawing + "\n~~~"
    }

    static func at(_ location: Int, in text: String) -> (CardDiagram, NSRange)? {
        let ns = text as NSString
        let regex = try! NSRegularExpression(pattern: #"^~~~typst\r?\n// kaster-diagram ([A-Za-z0-9+/=]+)\r?\n[\s\S]*?^~~~[ \t]*\r?$"#, options: .anchorsMatchLines)
        for match in regex.matches(in: text, range: NSRange(location: 0, length: ns.length)) where NSLocationInRange(location, match.range) || location == NSMaxRange(match.range) {
            guard let data = Data(base64Encoded: ns.substring(with: match.range(at: 1))),
                  let result = try? JSONDecoder().decode(Self.self, from: data), !result.values.isEmpty,
                  (result.kind != .venn || result.values.count == 3), (result.kind != .quadrants || result.values.count == 4) else { return nil }
            return (result, match.range)
        }
        return nil
    }
}
