import Foundation

/// Text checks on the typing path. Swift's `==` on a String bridged from AppKit (an editor's
/// text) compares with Unicode normalization, about 1.5 ms for a 30 KB card, and it ran several
/// times per keystroke. "Did the text change?" only needs the exact characters: compare UTF-16
/// units, which for AppKit's own strings is a memory comparison.
enum FastText {
    static func same(_ a: String, _ b: String) -> Bool {
        let x = a as NSString, y = b as NSString
        return x.length == y.length && x.isEqual(to: b)
    }
    static func same(_ a: String?, _ b: String?) -> Bool {
        switch (a, b) {
        case (nil, nil): return true
        case let (x?, y?): return same(x, y)
        default: return false
        }
    }
}
