@testable import NotebauerCore
import Foundation
import CoreGraphics

// Black-only printing filters each PDF through a Quartz filter, which isn't safe to use from two
// threads at once. Previews and board cards render in parallel; this must never crash.
let pdf = NSMutableData()
var box = CGRect(x: 0, y: 0, width: 360, height: 216)
let context = CGContext(consumer: CGDataConsumer(data: pdf as CFMutableData)!, mediaBox: &box, nil)!
context.beginPDFPage(nil)
context.setFillColor(CGColor(red: 0.2, green: 0.4, blue: 0.9, alpha: 1))
context.fill(CGRect(x: 40, y: 40, width: 120, height: 80))
context.endPDFPage()
context.closePDF()

var results = [Bool](repeating: false, count: 48)
let lock = NSLock()
DispatchQueue.concurrentPerform(iterations: results.count) { i in
    let ok = NotebauerTypesetter.grayscalePDF(pdf as Data) != nil
    lock.lock(); results[i] = ok; lock.unlock()
}
precondition(results.allSatisfy { $0 }, "every PDF is filtered")
print("Gray tone: PDFs filtered from many threads at once without crashing passed")
