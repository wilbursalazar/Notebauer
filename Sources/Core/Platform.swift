import Foundation
import CoreGraphics
#if canImport(AppKit)
import AppKit
/// Fonts, colours and images on Mac and iPad, so Core code is written once.
typealias PlatformFont = NSFont
typealias PlatformColor = NSColor
typealias PlatformImage = NSImage
#elseif canImport(UIKit)
import UIKit
typealias PlatformFont = UIFont
typealias PlatformColor = UIColor
typealias PlatformImage = UIImage
#endif

extension PlatformFont {
    /// The same font with bold and/or italic added (NSFontManager on Mac, symbolic traits on iPad).
    func adding(bold: Bool = false, italic: Bool = false) -> PlatformFont {
        #if canImport(AppKit)
        var font = self
        if bold { font = NSFontManager.shared.convert(font, toHaveTrait: .boldFontMask) }
        if italic { font = NSFontManager.shared.convert(font, toHaveTrait: .italicFontMask) }
        return font
        #else
        var traits = fontDescriptor.symbolicTraits
        if bold { traits.insert(.traitBold) }
        if italic { traits.insert(.traitItalic) }
        guard let descriptor = fontDescriptor.withSymbolicTraits(traits) else { return self }
        return UIFont(descriptor: descriptor, size: pointSize)
        #endif
    }
}

extension PlatformImage {
    /// The image's bitmap, or nil.
    var platformCGImage: CGImage? {
        #if canImport(AppKit)
        var rect = CGRect(origin: .zero, size: size)
        return cgImage(forProposedRect: &rect, context: nil, hints: nil)
        #else
        return cgImage
        #endif
    }
    /// Loads an image file (Mac and iPad name this differently).
    static func load(_ url: URL) -> PlatformImage? {
        #if canImport(AppKit)
        return NSImage(contentsOf: url)
        #else
        return UIImage(contentsOfFile: url.path)
        #endif
    }
}
