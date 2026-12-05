import Capacitor
import SwiftUI
import UIKit

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        NotebauerBridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

private class NotebauerBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(NotebauerPrintPlugin())
        bridge?.registerPluginInstance(NotebauerVaultPlugin())
    }
}

@objc(NotebauerPrintPlugin)
private class NotebauerPrintPlugin: CAPPlugin, CAPBridgedPlugin, UIPrintInteractionControllerDelegate {
    let identifier = "NotebauerPrintPlugin"
    let jsName = "NotebauerPrint"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "print", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openExternal", returnType: CAPPluginReturnPromise)
    ]
    private var paperSize = CGSize.zero
    private var printing = false

    @objc func print(_ call: CAPPluginCall) {
        guard let uri = call.getString("uri"), let url = URL(string: uri), url.isFileURL,
              let cache = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first,
              url.resolvingSymlinksInPath().path.hasPrefix(cache.appendingPathComponent("NotebauerPrint").resolvingSymlinksInPath().path + "/"),
              let width = call.getDouble("width"), let height = call.getDouble("height") else {
            call.reject("Could not open the PDF for printing.")
            return
        }
        DispatchQueue.main.async {
            guard UIPrintInteractionController.canPrint(url) else {
                call.reject("Could not open the PDF for printing.")
                return
            }
            guard UIPrintInteractionController.isPrintingAvailable, !self.printing else {
                call.reject("Printing is unavailable.")
                return
            }
            self.printing = true
            self.paperSize = CGSize(width: min(width, height) * 72, height: max(width, height) * 72)
            let printer = UIPrintInteractionController.shared
            let info = UIPrintInfo(dictionary: nil)
            info.jobName = call.getString("title") ?? "Notebauer"
            info.outputType = .general
            info.orientation = width > height ? .landscape : .portrait
            printer.printInfo = info
            printer.printingItem = url
            printer.delegate = self
            let complete: UIPrintInteractionController.CompletionHandler = { _, printed, error in
                self.printing = false
                if let error { call.reject(error.localizedDescription) }
                else { call.resolve(["printed": printed]) }
            }
            let presented: Bool
            if UIDevice.current.userInterfaceIdiom == .pad, let view = self.bridge?.viewController?.view {
                let center = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
                presented = printer.present(from: center, in: view, animated: true, completionHandler: complete)
            } else {
                presented = printer.present(animated: true, completionHandler: complete)
            }
            if !presented {
                self.printing = false
                call.reject("Could not show the print dialog.")
            }
        }
    }

    func printInteractionController(_ printer: UIPrintInteractionController, choosePaper paperList: [UIPrintPaper]) -> UIPrintPaper {
        UIPrintPaper.bestPaper(forPageSize: paperSize, withPapersFrom: paperList)
    }

    @objc func openExternal(_ call: CAPPluginCall) {
        guard let value = call.getString("url"), let url = URL(string: value),
              let scheme = url.scheme?.lowercased(), ["http", "https", "zotero"].contains(scheme) else {
            call.reject("This link is unsupported.")
            return
        }
        DispatchQueue.main.async {
            UIApplication.shared.open(url) { opened in
                if opened { call.resolve() }
                else { call.reject("No app could open this link.") }
            }
        }
    }
}
