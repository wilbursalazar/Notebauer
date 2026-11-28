import AppKit
import CoreGraphics

// Original vector artwork for Wordbauer. Run from the repository root.
let size = 1024
let context = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8,
                        bytesPerRow: size * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!

func color(_ hex: UInt32) -> CGColor {
    CGColor(red: CGFloat((hex >> 16) & 255) / 255, green: CGFloat((hex >> 8) & 255) / 255,
            blue: CGFloat(hex & 255) / 255, alpha: 1)
}

func rounded(_ x: CGFloat, _ y: CGFloat, _ width: CGFloat, _ height: CGFloat,
             _ radius: CGFloat, _ fill: UInt32) {
    context.setFillColor(color(fill))
    context.addPath(CGPath(roundedRect: CGRect(x: x, y: y, width: width, height: height),
                           cornerWidth: radius, cornerHeight: radius, transform: nil))
    context.fillPath()
}

func polygon(_ points: [CGPoint], _ fill: UInt32) {
    context.setFillColor(color(fill))
    context.addLines(between: points)
    context.closePath()
    context.fillPath()
}

func spark(_ x: CGFloat, _ y: CGFloat, _ radius: CGFloat, _ fill: UInt32) {
    let middle = radius * 0.23
    polygon([CGPoint(x: x, y: y + radius), CGPoint(x: x + middle, y: y + middle),
             CGPoint(x: x + radius, y: y), CGPoint(x: x + middle, y: y - middle),
             CGPoint(x: x, y: y - radius), CGPoint(x: x - middle, y: y - middle),
             CGPoint(x: x - radius, y: y), CGPoint(x: x - middle, y: y + middle)], fill)
}

rounded(80, 80, 864, 864, 196, 0x302641)
rounded(228, 230, 512, 308, 52, 0x775D91)
rounded(263, 272, 512, 308, 52, 0xB8A5CA)
rounded(300, 315, 512, 308, 52, 0xF2E8D8)
rounded(356, 427, 257, 16, 8, 0x6E516D)
rounded(356, 377, 186, 16, 8, 0x6E516D)
polygon([CGPoint(x: 347, y: 535), CGPoint(x: 467, y: 701),
         CGPoint(x: 566, y: 780), CGPoint(x: 548, y: 675),
         CGPoint(x: 639, y: 535)], 0x634578)
rounded(284, 510, 421, 42, 21, 0x634578)
spark(504, 611, 44, 0xF2D798)
spark(704, 710, 48, 0xF2D798)
spark(771, 768, 21, 0xF2D798)

let image = context.makeImage()!
let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:])!
try png.write(to: URL(fileURLWithPath: "Resources/Icon.png"))
