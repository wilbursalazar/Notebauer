import Capacitor
import SwiftUI
import UIKit
import WebKit

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        NotebauerBridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

private class NotebauerBridgeViewController: CAPBridgeViewController {
    /// A writing app's web view: inline predictions and the full Writing Tools in the editor, and no
    /// phone numbers, dates or addresses turned into links inside cards.
    override func webViewConfiguration(for instanceConfiguration: InstanceConfiguration) -> WKWebViewConfiguration {
        let configuration = super.webViewConfiguration(for: instanceConfiguration)
        configuration.dataDetectorTypes = []
        configuration.setURLSchemeHandler(BookServer.shared, forURLScheme: BookServer.scheme)
        if #available(iOS 17.0, *) { configuration.allowsInlinePredictions = true }
        if #available(iOS 18.0, *) { configuration.writingToolsBehavior = .complete }
        return configuration
    }

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(NotebauerPrintPlugin())
        bridge?.registerPluginInstance(NotebauerVaultPlugin())
        bridge?.registerPluginInstance(NotebauerHapticsPlugin())
        bridge?.registerPluginInstance(NotebauerLinksPlugin())
        bridge?.registerPluginInstance(NotebauerSharedPlugin())
        // A long press on a link in a card selects or opens the app's own menu, not Safari's preview.
        webView?.allowsLinkPreview = false
        // The page ends where a docked keyboard begins, on iPhone and iPad. The Keyboard plugin's own resizing
        // (now "none" in capacitor.config.json) left the page at full height on iOS 27, on iPad and on iPhone,
        // so the formatting bar sat behind the keyboard; the web view's frame can't be changed under SwiftUI.
        NotificationCenter.default.addObserver(self, selector: #selector(keyboardFrameWillChange(_:)),
                                               name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(keyboardWillHide(_:)),
                                               name: UIResponder.keyboardWillHideNotification, object: nil)
    }

    #if DEBUG
    /// Speed tests in the Simulator (apps/mobile/speed.py): runs NOTEBAUER_SCRIPT, a JavaScript file, in the page.
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard let path = ProcessInfo.processInfo.environment["NOTEBAUER_SCRIPT"],
              let script = try? String(contentsOfFile: path, encoding: .utf8) else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 5) { self.webView?.evaluateJavaScript(script) }
    }
    #endif

    private var keyboardOverlap: CGFloat = 0

    @objc private func keyboardFrameWillChange(_ notification: Notification) {
        guard let webView, let window = webView.window,
              let end = (notification.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue else { return }
        let keyboard = window.convert(end, from: window.screen.coordinateSpace)
        let page = webView.convert(webView.bounds, to: window)
        // A floating or undocked keyboard doesn't reach the bottom edge: the page keeps its height.
        let docked = keyboard.height > 0 && keyboard.maxY >= window.bounds.maxY - 1
            && keyboard.minX <= page.minX + 1 && keyboard.maxX >= page.maxX - 1
        setKeyboardOverlap(docked ? max(0, page.maxY - keyboard.minY) : 0)
    }

    @objc private func keyboardWillHide(_ notification: Notification) {
        setKeyboardOverlap(0)
    }

    /// The page leaves this much room at the bottom (--nb-keyboard) and the formatting bar sits on it. The web
    /// view's own frame can't be changed here: the SwiftUI host lays it out again at full height.
    private func setKeyboardOverlap(_ overlap: CGFloat) {
        guard let webView, abs(overlap - keyboardOverlap) >= 1 || overlap == 0 else { return }
        keyboardOverlap = overlap
        let points = Int(overlap.rounded())
        webView.evaluateJavaScript("""
        document.documentElement.style.setProperty('--nb-keyboard', '\(points)px');
        document.documentElement.classList.toggle('nb-keyboard-docked', \(points) > 0);
        window.dispatchEvent(new CustomEvent('notebauer-keyboard', { detail: { overlap: \(points) } }));
        """)
    }

    private var cornerInset: CGFloat = 0
    private var pageLoad: NSKeyValueObservation?

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        measureCorner()
        if pageLoad == nil {
            pageLoad = webView?.observe(\.isLoading) { [weak self] web, _ in
                if !web.isLoading { DispatchQueue.main.async { self?.sendCorner() } }
            }
        }
    }

    /// In a window smaller than the iPad's screen, iPadOS puts the window's own buttons over the top left corner, where the
    /// Back button is. The page keeps that much free there (--nb-corner), nothing where there are no such buttons.
    private func measureCorner() {
        guard #available(iOS 26.0, *), traitCollection.userInterfaceIdiom == .pad else { return }
        let plain = view.edgeInsets(for: .safeArea()), adapted = view.edgeInsets(for: .safeArea(cornerAdaptation: .horizontal))
        let inset = (adapted.left - plain.left).rounded()
        guard inset != cornerInset else { return }
        cornerInset = inset
        sendCorner()
    }

    private func sendCorner() {
        // A rounded corner alone asks for a few points; the bars' own padding covers that.
        webView?.evaluateJavaScript("document.documentElement.style.setProperty('--nb-corner', '\(cornerInset > 24 ? Int(cornerInset) : 0)px')")
    }

    override func viewWillTransition(to size: CGSize, with coordinator: UIViewControllerTransitionCoordinator) {
        super.viewWillTransition(to: size, with: coordinator)
        keyboardOverlap = -1 // the next keyboard notification measures again in the new size
    }

    /// The app's shortcuts, as iPadOS lists them while ⌘ is held on a hardware keyboard. Each one is
    /// replayed to the page as the keydown the web interface already handles, so there is one handler.
    private static let shortcuts: [(title: String, input: String, flags: UIKeyModifierFlags, key: String, code: String)] = [
        ("New Card", "n", .command, "n", "KeyN"),
        ("New Quick Card", "n", [.command, .shift], "N", "KeyN"),
        ("New Card from Same Book", "d", [.command, .shift], "D", "KeyD"),
        ("New Source", "b", [.command, .shift], "B", "KeyB"),
        ("Go to Card", "o", .command, "o", "KeyO"),
        ("Web Link", "k", .command, "k", "KeyK"),
        ("Find", "f", .command, "f", "KeyF"),
        ("Find and Replace", "f", [.command, .alternate, .shift], "F", "KeyF"),
        ("Search Library", "f", [.command, .alternate], "f", "KeyF"),
        ("Cite Source", "f", [.command, .shift], "F", "KeyF"),
        ("Maps", "b", [.command, .alternate], "b", "KeyB"),
        ("Books and PDFs", "r", [.command, .alternate], "r", "KeyR"),
        ("Show or Hide Sidebar", "s", [.command, .control], "s", "KeyS"),
        ("Save", "s", .command, "s", "KeyS"),
        ("Save PDF", "e", [.command, .shift], "E", "KeyE"),
        ("Print", "p", .command, "p", "KeyP"),
        ("Show or Hide Card Preview", "p", [.command, .alternate], "p", "KeyP"),
        ("Settings", ",", .command, ",", "Comma"),
        ("Continue Card", UIKeyCommand.inputDownArrow, [.command, .alternate], "ArrowDown", "ArrowDown"),
        ("Branch Card", UIKeyCommand.inputRightArrow, [.command, .alternate], "ArrowRight", "ArrowRight"),
        ("Parent Card", UIKeyCommand.inputUpArrow, .control, "ArrowUp", "ArrowUp"),
        ("First Child", UIKeyCommand.inputDownArrow, .control, "ArrowDown", "ArrowDown"),
        ("Previous Sibling", UIKeyCommand.inputLeftArrow, .control, "ArrowLeft", "ArrowLeft"),
        ("Next Sibling", UIKeyCommand.inputRightArrow, .control, "ArrowRight", "ArrowRight"),
    ]

    override var keyCommands: [UIKeyCommand]? {
        Self.shortcuts.enumerated().map { index, shortcut in
            let command = UIKeyCommand(title: shortcut.title, action: #selector(replayShortcut(_:)), input: shortcut.input,
                                       modifierFlags: shortcut.flags, propertyList: index)
            command.wantsPriorityOverSystemBehavior = true
            return command
        }
    }

    @objc private func replayShortcut(_ command: UIKeyCommand) {
        guard let index = command.propertyList as? Int, Self.shortcuts.indices.contains(index) else { return }
        let shortcut = Self.shortcuts[index]
        let script = """
        (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: '\(shortcut.key)', code: '\(shortcut.code)', \
        metaKey: \(shortcut.flags.contains(.command)), shiftKey: \(shortcut.flags.contains(.shift)), altKey: \(shortcut.flags.contains(.alternate)), \
        ctrlKey: \(shortcut.flags.contains(.control)), bubbles: true, cancelable: true }));
        """
        webView?.evaluateJavaScript(script)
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

/// The taps of feedback a native app gives: a menu opening under the finger, a swipe crossing the
/// point of no return, something done. UIKit's feedback generators, as Mail and Notes use them.
@objc(NotebauerHapticsPlugin)
private class NotebauerHapticsPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "NotebauerHapticsPlugin"
    let jsName = "NotebauerHaptics"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "impact", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "selection", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "notify", returnType: CAPPluginReturnPromise)
    ]

    @objc func impact(_ call: CAPPluginCall) {
        let style: UIImpactFeedbackGenerator.FeedbackStyle = switch call.getString("style") {
        case "light": .light
        case "rigid": .rigid
        case "soft": .soft
        case "heavy": .heavy
        default: .medium
        }
        DispatchQueue.main.async { UIImpactFeedbackGenerator(style: style).impactOccurred(); call.resolve() }
    }

    @objc func selection(_ call: CAPPluginCall) {
        DispatchQueue.main.async { UISelectionFeedbackGenerator().selectionChanged(); call.resolve() }
    }

    @objc func notify(_ call: CAPPluginCall) {
        let type: UINotificationFeedbackGenerator.FeedbackType = switch call.getString("type") {
        case "warning": .warning
        case "error": .error
        default: .success
        }
        DispatchQueue.main.async { UINotificationFeedbackGenerator().notificationOccurred(type); call.resolve() }
    }
}

/// Card deep links (notebauer://card/<uid>?path=…): iOS hands them to App.swift's onOpenURL, which
/// queues them here. The page takes them once a vault is open, and hears "link" for later ones.
@objc(NotebauerLinksPlugin)
final class NotebauerLinksPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "NotebauerLinksPlugin"
    let jsName = "NotebauerLinks"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "take", returnType: CAPPluginReturnPromise)]

    private static var pending: [String] = []
    private static weak var live: NotebauerLinksPlugin?

    static func receive(_ url: URL) {
        guard url.scheme?.lowercased() == "notebauer", url.absoluteString.count <= 4096 else { return }
        DispatchQueue.main.async {
            pending.append(url.absoluteString)
            if pending.count > 10 { pending.removeFirst() }
            live?.notifyListeners("link", data: [:])
        }
    }

    override func load() {
        DispatchQueue.main.async { Self.live = self }
    }

    @objc func take(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let links = Self.pending
            Self.pending = []
            call.resolve(["links": links])
        }
    }
}

/// Pages and text shared from other apps (Share/SharedClips.swift). The page makes a card of each, then removes it here.
@objc(NotebauerSharedPlugin)
final class NotebauerSharedPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "NotebauerSharedPlugin"
    let jsName = "NotebauerShared"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "waiting", returnType: CAPPluginReturnPromise),
                                            CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise)]

    @objc func waiting(_ call: CAPPluginCall) {
        do { call.resolve(["clips": try SharedClips.waiting()]) } catch { call.reject(error.localizedDescription) }
    }

    @objc func remove(_ call: CAPPluginCall) {
        do { try SharedClips.remove(call.getString("id") ?? ""); call.resolve() } catch { call.reject(error.localizedDescription) }
    }
}
