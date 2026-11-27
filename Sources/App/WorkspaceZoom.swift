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

/// Size text and controls in points so AppKit and SwiftUI draw at the display’s native resolution.
struct WorkspaceZoom: ViewModifier {
    let showLibrary: Bool
    let showFiles: Bool
    @AppStorage(EditorTextScale.key) private var storedScale = 1.0
    @AppStorage("kasterLibraryWidth") private var libraryWidth = 196.0
    @AppStorage("kasterNoteListWidth") private var filesWidth = 238.0

    func body(content: Content) -> some View {
        GeometryReader { geometry in
            let scale = EditorTextScale.clamped(storedScale)
            let columns = (showLibrary ? 46 : 0) + (showFiles ? filesWidth : 0)   // the icon strip, then the card list
            let width = max(geometry.size.width, (columns + 380) * scale)
            let height = max(geometry.size.height, 360 * scale)
            let overflowX = width > geometry.size.width + 0.5
            let overflowY = height > geometry.size.height + 0.5
            let axes: Axis.Set = (overflowX ? Axis.Set.horizontal : []).union(overflowY ? .vertical : [])
            ScrollView(axes) {
                content
                    .environment(\.interfaceScale, scale)
                    .font(.system(size: 13 * scale))
                    .frame(width: width, height: height)
            }
        }
    }
}
