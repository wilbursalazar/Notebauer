import SwiftUI
import UIKit
import PencilKit

/// A card or stack on the freeform canvas: where it is, how big, which is on top.
struct PadCanvasItem: Identifiable, Equatable {
    let id: UUID
    let rect: CGRect
    let layer: Int
    let isStack: Bool
}

/// How far things are being dragged right now (drawn live; saved when let go).
@MainActor
final class PadCanvasDrag: ObservableObject {
    @Published var offsets: [UUID: CGSize] = [:]
    @Published var sizes: [UUID: CGSize] = [:]
}

/// The freeform board's canvas: pinch to zoom, drag empty space to move around, drag a card,
/// stack or group's label to move it (snapping to the grid when on), drag a group's corner to
/// size it. A PencilKit layer on top holds what you draw with Apple Pencil; it zooms with the board.
struct PadZoomCanvas<Content: View>: UIViewRepresentable {
    let size: CGSize
    @Binding var zoom: Double
    let frames: [PadCanvasItem]
    let groups: [BoardGroup]
    let snap: Bool
    let drag: PadCanvasDrag
    let drawing: Data
    let drawingEnabled: Bool
    let fingerDraws: Bool
    let fitRequest: Int
    let move: ([UUID: CGPoint], CGPoint?) -> Void
    let moveGroup: (UUID, CGSize) -> Void
    let resizeGroup: (UUID, CGSize) -> Void
    let saveDrawing: (Data) -> Void
    @ViewBuilder let content: () -> Content

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> UIScrollView {
        let scroll = UIScrollView()
        scroll.minimumZoomScale = 0.3
        scroll.maximumZoomScale = 3
        scroll.delegate = context.coordinator
        scroll.backgroundColor = .clear
        scroll.contentInsetAdjustmentBehavior = .always
        let container = UIView(frame: CGRect(origin: .zero, size: size))
        let host = UIHostingController(rootView: AnyView(content()))
        host.view.backgroundColor = .clear
        host.view.frame = container.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        container.addSubview(host.view)
        let canvas = PKCanvasView(frame: container.bounds)
        canvas.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        canvas.backgroundColor = .clear
        canvas.isOpaque = false
        canvas.isScrollEnabled = false
        canvas.delegate = context.coordinator
        canvas.drawing = (try? PKDrawing(data: drawing)) ?? PKDrawing()
        container.addSubview(canvas)
        scroll.addSubview(container)
        scroll.contentSize = size
        let pan = UIPanGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.panned(_:)))
        pan.delegate = context.coordinator
        pan.maximumNumberOfTouches = 1
        container.addGestureRecognizer(pan)
        scroll.panGestureRecognizer.require(toFail: pan)
        let coordinator = context.coordinator
        coordinator.scroll = scroll
        coordinator.container = container
        coordinator.host = host
        coordinator.canvas = canvas
        coordinator.parent = self
        coordinator.loadedDrawing = drawing
        scroll.zoomScale = CGFloat(zoom)
        return scroll
    }

    func updateUIView(_ scroll: UIScrollView, context: Context) {
        let coordinator = context.coordinator
        coordinator.parent = self
        coordinator.host?.rootView = AnyView(content())
        if let container = coordinator.container, container.bounds.size != size {
            container.bounds.size = size
            container.frame.size = CGSize(width: size.width * scroll.zoomScale, height: size.height * scroll.zoomScale)
            scroll.contentSize = container.frame.size
        }
        if abs(scroll.zoomScale - CGFloat(zoom)) > 0.001, !scroll.isZooming { scroll.setZoomScale(CGFloat(zoom), animated: true) }
        if let canvas = coordinator.canvas {
            if coordinator.loadedDrawing != drawing, canvas.drawing.dataRepresentation() != drawing {
                coordinator.loadedDrawing = drawing
                canvas.drawing = (try? PKDrawing(data: drawing)) ?? PKDrawing()
            }
            canvas.isUserInteractionEnabled = drawingEnabled
            canvas.drawingPolicy = fingerDraws ? .anyInput : .pencilOnly
            coordinator.showTools(drawingEnabled)
        }
        if coordinator.fitRequest != fitRequest {
            coordinator.fitRequest = fitRequest
            coordinator.fit()
        }
    }

    static func dismantleUIView(_ scroll: UIScrollView, coordinator: Coordinator) {
        coordinator.showTools(false)
        coordinator.flushDrawing()
    }

    @MainActor final class Coordinator: NSObject, UIScrollViewDelegate, UIGestureRecognizerDelegate, PKCanvasViewDelegate {
        var parent: PadZoomCanvas?
        weak var scroll: UIScrollView?
        weak var container: UIView?
        var host: UIHostingController<AnyView>?
        weak var canvas: PKCanvasView?
        var loadedDrawing = Data()
        var fitRequest = 0
        private let tools = PKToolPicker()
        private var toolsShown = false
        private var saveWork: DispatchWorkItem?

        /// What a drag started on.
        private enum Target { case item(UUID, CGPoint), group(UUID, CGRect), resize(UUID, CGRect) }
        private var target: Target?

        func viewForZooming(in scrollView: UIScrollView) -> UIView? { container }

        func scrollViewDidEndZooming(_ scrollView: UIScrollView, with view: UIView?, atScale scale: CGFloat) {
            parent?.zoom = Double(scale)
        }

        // MARK: Dragging things

        private func hit(_ point: CGPoint) -> Target? {
            guard let parent else { return nil }
            if let item = parent.frames.filter({ $0.rect.contains(point) }).max(by: { $0.layer < $1.layer }) {
                return .item(item.id, item.rect.origin)
            }
            for group in parent.groups.reversed() {
                let corner = CGRect(x: group.frame.maxX - 44, y: group.frame.maxY - 44, width: 44, height: 44)
                if corner.contains(point) { return .resize(group.id, group.frame) }
                let label = CGRect(x: group.frame.minX, y: group.frame.minY, width: min(group.frame.width, 360), height: 56)
                if label.contains(point) { return .group(group.id, group.frame) }
            }
            return nil
        }

        func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
            guard let container else { return false }
            target = hit(gesture.location(in: container))
            return target != nil
        }

        @objc func panned(_ gesture: UIPanGestureRecognizer) {
            guard let parent, let container, let target else { return }
            let translation = gesture.translation(in: container)
            let delta = CGSize(width: translation.x, height: translation.y)
            switch gesture.state {
            case .changed:
                switch target {
                case .item(let id, _), .group(let id, _): parent.drag.offsets[id] = delta
                case .resize(let id, let frame): parent.drag.sizes[id] = CGSize(width: max(200, frame.width + delta.width), height: max(160, frame.height + delta.height))
                }
            case .ended:
                switch target {
                case .item(let id, let origin):
                    var point = CGPoint(x: max(0, origin.x + delta.width), y: max(0, origin.y + delta.height))
                    if parent.snap { point = CGPoint(x: (point.x / 20).rounded() * 20, y: (point.y / 20).rounded() * 20) }
                    parent.move([id: point], gesture.location(in: container))
                    parent.drag.offsets[id] = nil
                case .group(let id, _):
                    parent.moveGroup(id, delta)
                    parent.drag.offsets[id] = nil
                case .resize(let id, let frame):
                    parent.resizeGroup(id, CGSize(width: max(200, frame.width + delta.width), height: max(160, frame.height + delta.height)))
                    parent.drag.sizes[id] = nil
                }
                self.target = nil
            case .cancelled, .failed:
                switch target {
                case .item(let id, _), .group(let id, _): parent.drag.offsets[id] = nil
                case .resize(let id, _): parent.drag.sizes[id] = nil
                }
                self.target = nil
            default: break
            }
        }

        func fit() {
            guard let parent, let scroll, let first = parent.frames.first?.rect else { return }
            let all = parent.frames.map(\.rect).reduce(first) { $0.union($1) }.insetBy(dx: -40, dy: -40)
            scroll.zoom(to: all, animated: true)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in
                if let scale = self?.scroll?.zoomScale { self?.parent?.zoom = Double(scale) }
            }
        }

        // MARK: Drawing

        func showTools(_ show: Bool) {
            guard let canvas, show != toolsShown else { return }
            toolsShown = show
            tools.setVisible(show, forFirstResponder: canvas)
            if show {
                tools.addObserver(canvas)
                canvas.becomeFirstResponder()
            } else {
                tools.removeObserver(canvas)
                canvas.resignFirstResponder()
                flushDrawing()
            }
        }

        func canvasViewDrawingDidChange(_ canvasView: PKCanvasView) {
            saveWork?.cancel()
            let work = DispatchWorkItem { [weak self] in self?.flushDrawing() }
            saveWork = work
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.2, execute: work)
        }

        func flushDrawing() {
            saveWork?.cancel(); saveWork = nil
            guard let canvas, let parent else { return }
            let data = canvas.drawing.strokes.isEmpty && parent.drawing.isEmpty ? Data() : canvas.drawing.dataRepresentation()
            guard data != loadedDrawing else { return }
            loadedDrawing = data
            parent.saveDrawing(data)
        }
    }
}
