import SwiftUI

private struct InterfaceScaleKey: EnvironmentKey {
    static let defaultValue: CGFloat = 1
}

extension EnvironmentValues {
    var interfaceScale: CGFloat {
        get { self[InterfaceScaleKey.self] }
        set { self[InterfaceScaleKey.self] = newValue }
    }
}

/// Lay out at the available logical size first, then scale the whole live view, including AppKit editors.
struct WorkspaceZoom: ViewModifier {
    let showLibrary: Bool
    let showFiles: Bool
    @AppStorage(EditorTextScale.key) private var storedScale = 1.0
    @AppStorage("kasterLibraryWidth") private var libraryWidth = 196.0
    @AppStorage("kasterNoteListWidth") private var filesWidth = 238.0

    func body(content: Content) -> some View {
        GeometryReader { geometry in
            let scale = EditorTextScale.clamped(storedScale)
            let columns = (showLibrary ? libraryWidth : 0) + (showFiles ? filesWidth : 0)
            let width = max(geometry.size.width / scale, max(640, columns + 380))
            let height = max(geometry.size.height / scale, 360)
            let overflowX = width * scale > geometry.size.width + 0.5
            let overflowY = height * scale > geometry.size.height + 0.5
            let axes: Axis.Set = (overflowX ? Axis.Set.horizontal : []).union(overflowY ? .vertical : [])
            ScrollView(axes) {
                content
                    .environment(\.interfaceScale, scale)
                    .frame(width: width, height: height)
                    .scaleEffect(scale, anchor: .topLeading)
                    .frame(width: width * scale, height: height * scale, alignment: .topLeading)
            }
        }
    }
}
