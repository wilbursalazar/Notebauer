import SwiftUI
import UIKit

/// The chosen theme (the same "cardifyAppearance" setting and colours as the Mac) for iPad screens.
struct PadTheme {
    let colors: ThemeColors?

    init(stored: String) { colors = ThemeCatalog.colors(for: stored) }

    static func uiColor(_ hex: UInt32) -> UIColor {
        UIColor(red: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255, blue: CGFloat(hex & 0xff) / 255, alpha: 1)
    }
    var scheme: ColorScheme? { colors.map { $0.dark ? .dark : .light } }
    var accent: Color { colors.map { Color(uiColor: Self.uiColor($0.accent)) } ?? Color(red: 0.42, green: 0.25, blue: 0.76) }
    var page: Color { colors.map { Color(uiColor: Self.uiColor($0.background)) } ?? Color(uiColor: .systemBackground) }
    /// The theme's backdrop: background easing into its gradient end.
    var backdrop: LinearGradient {
        guard let colors else { return LinearGradient(colors: [Color(uiColor: .systemBackground)], startPoint: .top, endPoint: .bottom) }
        return LinearGradient(colors: [Color(uiColor: Self.uiColor(colors.background)), Color(uiColor: Self.uiColor(colors.gradientEnd))],
                              startPoint: .topLeading, endPoint: .bottomTrailing)
    }
    /// Editor colours: the theme's ink and accent, symbols faint.
    var editor: PadLiveStyle.Palette {
        guard let colors else { return PadLiveStyle.Palette() }
        let ink = Self.uiColor(colors.text)
        return PadLiveStyle.Palette(ink: ink, accent: Self.uiColor(colors.accent), faint: ink.withAlphaComponent(0.3))
    }
}
