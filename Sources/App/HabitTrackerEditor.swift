import SwiftUI
import AppKit
import CoreText

struct HabitTrackerEditor: View {
    @Binding var tracker: HabitTracker
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            TextField("Weekly habits", text: $tracker.title).font(.headline).textFieldStyle(.roundedBorder)
            // Rows start at the top-left; a two-way scroll view would otherwise centre a short list.
            GeometryReader { geometry in
            ScrollView([.vertical, .horizontal]) {
                VStack(alignment: .leading, spacing: 6) {
                    HStack(spacing: 4) {
                        Text("Habit").font(.caption.weight(.semibold)).foregroundStyle(.secondary).frame(width: 200, alignment: .leading)
                        ForEach(HabitTracker.days, id: \.self) { day in Text(day).font(.caption.weight(.medium)).foregroundStyle(.secondary).frame(width: 30) }
                        Text("").frame(width: 24)
                    }
                    ForEach($tracker.rows) { $row in
                        HStack(spacing: 4) {
                            TextField("Name", text: $row.name).textFieldStyle(.roundedBorder).frame(width: 200)
                            ForEach(0..<7, id: \.self) { i in
                                Button { row.checked[i].toggle() } label: {
                                    // Drawn like the printed card: a box, crossed when done, in the workspace's color.
                                    RoundedRectangle(cornerRadius: 5)
                                        .fill(row.checked[i] ? Color.accentColor.opacity(0.16) : Color.clear)
                                        .overlay(RoundedRectangle(cornerRadius: 5).stroke(row.checked[i] ? Color.accentColor : Color.secondary.opacity(0.55), lineWidth: 1))
                                        .overlay { if row.checked[i] { Image(systemName: "xmark").font(.system(size: 12, weight: .semibold)).foregroundStyle(Color.accentColor) } }
                                        .frame(width: 28, height: 28).padding(1).contentShape(Rectangle())
                                }.buttonStyle(.plain).help("\(HabitTracker.days[i]): \(row.checked[i] ? "Done" : "Not done")")
                            }
                            Button { tracker.rows.removeAll { $0.id == row.id } } label: { Image(systemName: "minus.circle") }
                                .buttonStyle(.plain).foregroundStyle(.secondary).help("Remove habit")
                        }
                    }
                    Button { tracker.rows.append(HabitRow()) } label: { Label("Add habit", systemImage: "plus") }
                        .buttonStyle(.borderless).padding(.top, 6)
                }
                .padding(.vertical, 4)
                .frame(minWidth: geometry.size.width, minHeight: geometry.size.height, alignment: .topLeading)
            }
            }
            Text("Click a box to mark or clear an X. Printed cards can also be filled in by hand.").font(.caption).foregroundStyle(.secondary)
        }
    }
}
