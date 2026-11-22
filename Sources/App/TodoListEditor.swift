import SwiftUI
import AppKit

struct TodoListEditor: View {
    @Binding var list: TodoList
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            TextField("To-do list", text: $list.title).font(.headline).textFieldStyle(.roundedBorder)
            ScrollView {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach($list.rows) { $item in
                        HStack(spacing: 8) {
                            // Crossed when done, like the printed card, in the workspace's color.
                            Button { item.done.toggle() } label: {
                                Image(systemName: item.done ? "xmark.square.fill" : "square")
                                    .font(.system(size: 15)).foregroundStyle(item.done ? Color.accentColor : Color.secondary)
                            }.buttonStyle(.plain).help(item.done ? "Mark incomplete" : "Mark complete")
                            TextField("Task", text: $item.text)
                                .textFieldStyle(.plain)
                                .foregroundStyle(item.done ? .secondary : .primary)
                            Button {
                                let id = item.id
                                list.rows.removeAll { $0.id == id }
                            } label: {
                                Image(systemName: "minus.circle")
                            }.buttonStyle(.plain).foregroundStyle(.secondary).help("Remove task")
                        }
                        .padding(.vertical, 3)
                        Divider().opacity(0.5)
                    }
                    Button { list.rows.append(TodoItem()) } label: { Label("Add task", systemImage: "plus") }
                        .buttonStyle(.borderless).padding(.top, 6)
                }
                .frame(maxWidth: .infinity, alignment: .topLeading)
            }
            Text("Click a box to mark or clear a task. You can also write on the printed card.")
                .font(.caption).foregroundStyle(.secondary)
        }
    }
}
