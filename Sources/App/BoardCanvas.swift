import SwiftUI
import AppKit
import QuartzCore

/// The freeform board as a native canvas. The cards and stacks keep their SwiftUI faces, each in
/// its own view; moving, panning and zooming are AppKit and Core Animation, so a drag moves one
/// view (not the whole board) and stays smooth on a full board.
///
/// Mouse: drag a card or stack to move it (snapping to the others' edges, with guides); drag a
/// group's label to move it with its cards, its corner to resize; drag on empty space to select
/// several; ⌥-drag, or two-finger scroll, to move around; pinch or ⌘-scroll to zoom.
struct BoardCanvas: NSViewRepresentable {
    struct Item {
        let id: UUID
        /// Top-left corner, in board units.
        let position: CGPoint
        let layer: Int
        let content: AnyView
    }
    let items: [Item]
    let groups: [BoardGroup]
    let links: [BoardLink]
    let groupContent: (BoardGroup) -> AnyView
    let linkContent: (BoardLink) -> AnyView
    let scale: CGFloat
    let snap: Bool
    let chosen: Set<UUID>
    /// Changes to ask the canvas to fit everything (or, when `fitChosen`, the chosen cards).
    let fitRequest: Int
    let fitChosen: Bool
    /// Cards and stacks moved to these positions (board units); `dropPoint` is where a single
    /// card was let go (to drop it into a stack).
    let move: (_ positions: [UUID: CGPoint], _ dropPoint: CGPoint?) -> Void
    let moveGroup: (UUID, CGSize) -> Void
    let resizeGroup: (UUID, CGSize) -> Void
    let connect: (UUID, UUID) -> Void
    let choose: (Set<UUID>) -> Void
    let zoomTo: (CGFloat) -> Void

    func makeNSView(context: Context) -> CanvasView {
        let view = CanvasView()
        view.parent = self
        view.apply()
        return view
    }

    func updateNSView(_ view: CanvasView, context: Context) {
        let fit = fitRequest != view.parent?.fitRequest
        view.parent = self
        view.apply()
        if fit { view.fit(chosenOnly: fitChosen) }
    }

    static func dismantleNSView(_ view: CanvasView, coordinator: ()) { view.stop() }

    // MARK: The canvas view

    final class CanvasView: NSView {
        var parent: BoardCanvas?
        /// Everything on the board, moved as one by panning (its frame origin is the pan).
        private let content = FlippedView()
        private var itemViews: [UUID: NSHostingView<AnyView>] = [:]
        private var groupViews: [UUID: NSHostingView<AnyView>] = [:]
        private var linkViews: [UUID: NSHostingView<AnyView>] = [:]
        private let linkLayer = CAShapeLayer()
        private let arrowLayer = CAShapeLayer()
        private let guideLayer = CAShapeLayer()
        private let marqueeLayer = CAShapeLayer()
        private let connectLayer = CAShapeLayer()
        private let connectHandle = NSImageView()
        private var monitor: Any?
        private var pan = CGPoint(x: 0, y: 0)
        /// While pinching: how much the drawn board is scaled beyond `scale` (then made sharp).
        private var liveZoom: CGFloat = 1
        /// The zoom asked of SwiftUI when a pinch ended; the live scaling stays until it arrives.
        private var pendingScale: CGFloat?
        private var zoomCommit: DispatchWorkItem?
        private var gesture: Gesture?
        private var hoveredItem: UUID?
        private var spaceDown = false

        private enum Gesture {
            case pending(start: CGPoint, target: Target)
            case moving(start: CGPoint, origins: [UUID: CGPoint], primary: UUID)
            case movingGroup(start: CGPoint, group: UUID, members: [UUID: CGPoint], frame: CGRect)
            case resizing(start: CGPoint, group: UUID, frame: CGRect)
            case marquee(start: CGPoint)
            case panning(start: CGPoint, pan: CGPoint)
            case connecting(from: UUID)
        }
        private enum Target { case item(UUID), groupLabel(UUID), groupCorner(UUID), handle(UUID), empty }

        override var isFlipped: Bool { true }
        override var acceptsFirstResponder: Bool { true }

        init() {
            super.init(frame: .zero)
            wantsLayer = true
            layer?.masksToBounds = true
            content.wantsLayer = true
            addSubview(content)
            for shape in [linkLayer, arrowLayer] { content.layer?.addSublayer(shape) }
            linkLayer.fillColor = nil
            linkLayer.lineWidth = 2
            for shape in [guideLayer, marqueeLayer, connectLayer] { layer?.addSublayer(shape) }
            guideLayer.lineWidth = 1
            guideLayer.lineDashPattern = [4, 3]
            guideLayer.fillColor = nil
            marqueeLayer.lineWidth = 1
            connectLayer.lineWidth = 2
            connectLayer.lineDashPattern = [6, 4]
            connectLayer.fillColor = nil
            connectHandle.image = NSImage(systemSymbolName: "plus.circle.fill", accessibilityDescription: "Connect")?
                .withSymbolConfiguration(.init(pointSize: 18, weight: .regular))
            connectHandle.contentTintColor = .controlAccentColor
            connectHandle.isHidden = true
            connectHandle.toolTip = "Drag to another card or stack to connect them"
            addSubview(connectHandle)
            updateColors()
        }
        required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

        override func viewDidChangeEffectiveAppearance() {
            super.viewDidChangeEffectiveAppearance()
            updateColors()
        }
        private func updateColors() {
            effectiveAppearance.performAsCurrentDrawingAppearance {
                linkLayer.strokeColor = NSColor.labelColor.withAlphaComponent(0.5).cgColor
                arrowLayer.fillColor = NSColor.labelColor.withAlphaComponent(0.6).cgColor
                guideLayer.strokeColor = NSColor.controlAccentColor.cgColor
                marqueeLayer.strokeColor = NSColor.controlAccentColor.withAlphaComponent(0.8).cgColor
                marqueeLayer.fillColor = NSColor.controlAccentColor.withAlphaComponent(0.08).cgColor
                connectLayer.strokeColor = NSColor.controlAccentColor.cgColor
                layer?.backgroundColor = NSColor.secondaryLabelColor.withAlphaComponent(0.08).cgColor
            }
        }

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            stop()
            guard window != nil else { return }
            monitor = NSEvent.addLocalMonitorForEvents(matching: [.leftMouseDown, .leftMouseDragged, .leftMouseUp, .scrollWheel, .magnify,
                                                                  .mouseMoved, .keyDown, .keyUp]) { [weak self] event in
                self?.handle(event) ?? event
            }
            window?.acceptsMouseMovedEvents = true
        }
        func stop() { if let monitor { NSEvent.removeMonitor(monitor); self.monitor = nil } }

        override func layout() {
            super.layout()
            layoutContent()
        }

        // MARK: Geometry

        /// The zoom the cards are drawn at (until a pinch's new zoom arrives, the old one).
        private var scale: CGFloat { pendingScale == nil ? (parent?.scale ?? 1) : (drawnScale ?? parent?.scale ?? 1) }
        private var drawnScale: CGFloat?
        /// Board units → points on screen.
        private var effective: CGFloat { scale * liveZoom }

        private func layoutContent() {
            content.frame = CGRect(origin: pan, size: CGSize(width: 60000, height: 60000))
            content.bounds = CGRect(origin: .zero, size: CGSize(width: 60000 / liveZoom, height: 60000 / liveZoom))
            guideLayer.frame = bounds; marqueeLayer.frame = bounds; connectLayer.frame = bounds
        }

        /// A point on the canvas → a board point.
        private func boardPoint(_ point: CGPoint) -> CGPoint {
            CGPoint(x: (point.x - pan.x) / effective, y: (point.y - pan.y) / effective)
        }
        /// A rect in board units → on the canvas.
        private func canvasRect(_ rect: CGRect) -> CGRect {
            CGRect(x: rect.minX * effective + pan.x, y: rect.minY * effective + pan.y, width: rect.width * effective, height: rect.height * effective)
        }
        /// Where a card or stack is, in board units (as drawn now).
        private func boardRect(_ id: UUID) -> CGRect? {
            guard let view = itemViews[id] else { return nil }
            let f = view.frame
            return CGRect(x: f.minX / scale, y: f.minY / scale, width: f.width / scale, height: f.height / scale)
        }

        // MARK: Showing the board

        func apply() {
            guard let parent else { return }
            if let pending = pendingScale, abs(parent.scale - pending) < 0.001 {
                pendingScale = nil
                drawnScale = nil
                liveZoom = 1
            }
            // Groups (behind), then cards and stacks in their layers.
            sync(&groupViews, ids: parent.groups.map(\.id)) { id in parent.groups.first { $0.id == id }.map(parent.groupContent) }
            for group in parent.groups {
                guard let view = groupViews[group.id] else { continue }
                view.frame = CGRect(x: group.frame.minX * scale, y: group.frame.minY * scale,
                                    width: max(160, group.frame.width * scale), height: max(100, group.frame.height * scale))
            }
            let ordered = parent.items.sorted { $0.layer < $1.layer }
            sync(&itemViews, ids: ordered.map(\.id)) { id in parent.items.first { $0.id == id }?.content }
            for item in ordered {
                guard let view = itemViews[item.id] else { continue }
                if case .moving(_, let origins, _) = gesture, origins[item.id] != nil { continue }
                let size = view.fittingSize
                view.frame = CGRect(origin: CGPoint(x: item.position.x * scale, y: item.position.y * scale), size: size)
            }
            // Stacking order: groups at the back, then cards and stacks by layer.
            var order: [NSView] = parent.groups.compactMap { groupViews[$0.id] }
            order += ordered.compactMap { itemViews[$0.id] }
            sync(&linkViews, ids: parent.links.map(\.id)) { id in parent.links.first { $0.id == id }.map(parent.linkContent) }
            order += parent.links.compactMap { linkViews[$0.id] }
            if content.subviews != order { content.subviews = order }
            layoutLinks()
            layoutContent()
        }

        /// Makes, updates and removes hosted views for a set of ids.
        private func sync(_ views: inout [UUID: NSHostingView<AnyView>], ids: [UUID], content: (UUID) -> AnyView?) {
            let wanted = Set(ids)
            for (id, view) in views where !wanted.contains(id) { view.removeFromSuperview(); views[id] = nil }
            for id in ids {
                guard let root = content(id) else { continue }
                if let view = views[id] { view.rootView = root }
                else { views[id] = NSHostingView(rootView: root) }
            }
        }

        /// The lines between cards, and their middles (labels or handles).
        private func layoutLinks() {
            guard let parent else { return }
            let lines = CGMutablePath(), arrows = CGMutablePath()
            for link in parent.links {
                guard let from = itemViews[link.from]?.frame, let to = itemViews[link.to]?.frame else { linkViews[link.id]?.isHidden = true; continue }
                let start = Self.edge(of: from, toward: CGPoint(x: to.midX, y: to.midY))
                let end = Self.edge(of: to, toward: CGPoint(x: from.midX, y: from.midY))
                lines.move(to: start); lines.addLine(to: end)
                let angle = atan2(end.y - start.y, end.x - start.x), size: CGFloat = 10 * scale
                arrows.move(to: end)
                arrows.addLine(to: CGPoint(x: end.x - size * cos(angle - .pi / 7), y: end.y - size * sin(angle - .pi / 7)))
                arrows.addLine(to: CGPoint(x: end.x - size * cos(angle + .pi / 7), y: end.y - size * sin(angle + .pi / 7)))
                arrows.closeSubpath()
                if let view = linkViews[link.id] {
                    view.isHidden = false
                    let size = view.fittingSize
                    view.frame = CGRect(x: (start.x + end.x) / 2 - size.width / 2, y: (start.y + end.y) / 2 - size.height / 2, width: size.width, height: size.height)
                }
            }
            CATransaction.begin(); CATransaction.setDisableActions(true)
            linkLayer.lineWidth = 2 * scale
            linkLayer.path = lines; arrowLayer.path = arrows
            CATransaction.commit()
        }

        static func edge(of rect: CGRect, toward point: CGPoint) -> CGPoint {
            let center = CGPoint(x: rect.midX, y: rect.midY)
            let dx = point.x - center.x, dy = point.y - center.y
            guard dx != 0 || dy != 0 else { return center }
            let t = min(dx == 0 ? .infinity : (rect.width / 2) / abs(dx), dy == 0 ? .infinity : (rect.height / 2) / abs(dy))
            return CGPoint(x: center.x + dx * t, y: center.y + dy * t)
        }

        // MARK: Fit and focus

        func fit(chosenOnly: Bool) {
            guard let parent else { return }
            var rects: [CGRect] = parent.items.filter { !chosenOnly || parent.chosen.contains($0.id) }.compactMap { boardRect($0.id) }
            if !chosenOnly { rects += parent.groups.map(\.frame) }
            guard let first = rects.first, bounds.width > 0 else { return }
            let box = rects.dropFirst().reduce(first) { $0.union($1) }.insetBy(dx: -40, dy: -40)
            let target = BoardZoom.clamped(Double(min(bounds.width / box.width, bounds.height / box.height)))
            // The new zoom is applied by SwiftUI; the pan centres the box at that zoom.
            pan = CGPoint(x: (bounds.width - box.width * target) / 2 - box.minX * target,
                          y: (bounds.height - box.height * target) / 2 - box.minY * target)
            NSAnimationContext.runAnimationGroup { context in
                context.duration = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? 0 : 0.25
                context.allowsImplicitAnimation = true
                layoutContent()
            }
            if target != scale { parent.zoomTo(target) }
        }

        // MARK: Events

        private func inside(_ event: NSEvent) -> CGPoint? {
            guard let window, event.window === window, !isHidden, superview != nil else { return nil }
            let point = convert(event.locationInWindow, from: nil)
            guard bounds.contains(point) else { return nil }
            // Not when another view (a sheet, a popover, a menu) is in front of the canvas here.
            if let hit = window.contentView?.superview?.hitTest(event.locationInWindow), !hit.isDescendant(of: self), hit !== self { return nil }
            return point
        }

        private func target(at point: CGPoint) -> Target {
            if !connectHandle.isHidden, connectHandle.frame.insetBy(dx: -4, dy: -4).contains(point), let hovered = hoveredItem { return .handle(hovered) }
            guard let parent else { return .empty }
            let local = content.convert(point, from: self)
            for view in content.subviews.reversed() {
                guard view.frame.contains(local) else { continue }
                if let id = itemViews.first(where: { $0.value === view })?.key { return .item(id) }
                if linkViews.values.contains(where: { $0 === view }) { return .empty }   // its own menu and double-click
                if let id = groupViews.first(where: { $0.value === view })?.key, let group = parent.groups.first(where: { $0.id == id }) {
                    let rect = canvasRect(group.frame)
                    if CGRect(x: rect.maxX - 24, y: rect.maxY - 24, width: 24, height: 24).contains(point) { return .groupCorner(id) }
                    if CGRect(x: rect.minX, y: rect.minY, width: rect.width, height: 44 * effective).contains(point) { return .groupLabel(id) }
                }
            }
            return .empty
        }

        func handle(_ event: NSEvent) -> NSEvent? {
            switch event.type {
            case .keyDown, .keyUp:
                // Space held over the board pans (not while typing in a text field).
                guard event.keyCode == 49, !(window?.firstResponder is NSText) else { return event }
                if inside(event) != nil || spaceDown { spaceDown = event.type == .keyDown; return nil }
                return event
            case .scrollWheel:
                guard inside(event) != nil, let point = inside(event) else { return event }
                if event.modifierFlags.contains(.command) {
                    zoom(by: 1 + event.scrollingDeltaY * (event.hasPreciseScrollingDeltas ? 0.01 : 0.08), at: point, ended: false)
                    scheduleZoomCommit()
                } else {
                    let factor: CGFloat = event.hasPreciseScrollingDeltas ? 1 : 10
                    pan.x += event.scrollingDeltaX * factor; pan.y += event.scrollingDeltaY * factor
                    layoutContent(); hideHandle()
                }
                return nil
            case .magnify:
                guard let point = inside(event) else { return event }
                zoom(by: 1 + event.magnification, at: point, ended: event.phase == .ended || event.phase == .cancelled)
                return nil
            case .mouseMoved:
                if let point = inside(event) { hover(at: point) } else { hideHandle() }
                return event
            case .leftMouseDown:
                guard let point = inside(event) else { return event }
                if event.modifierFlags.contains(.option) || spaceDown {
                    gesture = .panning(start: point, pan: pan); NSCursor.closedHand.push(); return nil
                }
                let hit = target(at: point)
                if case .handle(let id) = hit { gesture = .connecting(from: id); return nil }
                gesture = .pending(start: point, target: hit)
                if case .empty = hit, event.clickCount == 1 { return event }
                return event
            case .leftMouseDragged:
                guard let gesture else { return event }
                let point = convert(event.locationInWindow, from: nil)
                drag(gesture, to: point)
                if case .pending = self.gesture { return event }
                return nil
            case .leftMouseUp:
                guard let current = gesture else { return event }
                gesture = nil
                let point = convert(event.locationInWindow, from: nil)
                switch current {
                case .pending(_, let hit):
                    if case .empty = hit { parent?.choose([]) }
                    return event
                case .panning:
                    NSCursor.pop()
                    return nil
                default:
                    finish(current, at: point)
                    return nil
                }
            default:
                return event
            }
        }

        private func drag(_ current: Gesture, to point: CGPoint) {
            guard let parent else { return }
            switch current {
            case .pending(let start, let hit):
                guard hypot(point.x - start.x, point.y - start.y) > 3 else { return }
                switch hit {
                case .item(let id):
                    // Drag every chosen card with it, or just this one.
                    let moving = parent.chosen.contains(id) && parent.chosen.count > 1 ? parent.chosen : [id]
                    var origins: [UUID: CGPoint] = [:]
                    for other in moving { if let rect = boardRect(other) { origins[other] = rect.origin } }
                    for other in moving { if let view = itemViews[other] { content.addSubview(view, positioned: .above, relativeTo: nil) } }
                    gesture = .moving(start: start, origins: origins, primary: id)
                case .groupLabel(let id):
                    guard let group = parent.groups.first(where: { $0.id == id }) else { return }
                    var members: [UUID: CGPoint] = [:]
                    for item in parent.items where group.frame.contains(item.position) { members[item.id] = item.position }
                    gesture = .movingGroup(start: start, group: id, members: members, frame: group.frame)
                case .groupCorner(let id):
                    guard let group = parent.groups.first(where: { $0.id == id }) else { return }
                    gesture = .resizing(start: start, group: id, frame: group.frame)
                case .empty:
                    gesture = .marquee(start: start)
                case .handle(let id):
                    gesture = .connecting(from: id)
                }
                hideHandle()
                if let next = gesture, case .pending = next {} else if let next = gesture { drag(next, to: point) }
            case .moving(let start, let origins, let primary):
                var delta = CGSize(width: (point.x - start.x) / effective, height: (point.y - start.y) / effective)
                if let origin = origins[primary], let size = boardRect(primary)?.size {
                    let proposed = CGRect(origin: CGPoint(x: origin.x + delta.width, y: origin.y + delta.height), size: size)
                    let (snapped, guides) = snapping(proposed, ignoring: Set(origins.keys))
                    delta.width += snapped.minX - proposed.minX
                    delta.height += snapped.minY - proposed.minY
                    showGuides(guides)
                }
                CATransaction.begin(); CATransaction.setDisableActions(true)
                for (id, origin) in origins {
                    itemViews[id]?.setFrameOrigin(CGPoint(x: max(0, origin.x + delta.width) * scale, y: max(0, origin.y + delta.height) * scale))
                }
                layoutLinks()
                CATransaction.commit()
            case .movingGroup(let start, let id, let members, let frame):
                let delta = CGSize(width: (point.x - start.x) / effective, height: (point.y - start.y) / effective)
                CATransaction.begin(); CATransaction.setDisableActions(true)
                groupViews[id]?.setFrameOrigin(CGPoint(x: max(0, frame.minX + delta.width) * scale, y: max(0, frame.minY + delta.height) * scale))
                for (member, origin) in members {
                    itemViews[member]?.setFrameOrigin(CGPoint(x: max(0, origin.x + delta.width) * scale, y: max(0, origin.y + delta.height) * scale))
                }
                layoutLinks()
                CATransaction.commit()
            case .resizing(let start, let id, let frame):
                let size = CGSize(width: max(160, frame.width + (point.x - start.x) / effective), height: max(100, frame.height + (point.y - start.y) / effective))
                groupViews[id]?.setFrameSize(CGSize(width: size.width * scale, height: size.height * scale))
            case .marquee(let start):
                let rect = CGRect(x: min(start.x, point.x), y: min(start.y, point.y), width: abs(point.x - start.x), height: abs(point.y - start.y))
                CATransaction.begin(); CATransaction.setDisableActions(true)
                marqueeLayer.path = CGPath(rect: rect, transform: nil)
                CATransaction.commit()
                let chosen = Set(parent.items.compactMap { item -> UUID? in
                    guard let view = itemViews[item.id] else { return nil }
                    return convert(view.frame, from: content).intersects(rect) ? item.id : nil
                })
                if chosen != parent.chosen { parent.choose(chosen) }
            case .panning(let start, let origin):
                pan = CGPoint(x: origin.x + point.x - start.x, y: origin.y + point.y - start.y)
                layoutContent()
            case .connecting(let from):
                guard let rect = itemViews[from].map({ convert($0.frame, from: content) }) else { return }
                CATransaction.begin(); CATransaction.setDisableActions(true)
                let path = CGMutablePath(); path.move(to: CGPoint(x: rect.maxX, y: rect.midY)); path.addLine(to: point)
                connectLayer.path = path
                CATransaction.commit()
            }
        }

        private func finish(_ current: Gesture, at point: CGPoint) {
            guard let parent else { return }
            showGuides([])
            switch current {
            case .moving(_, let origins, let primary):
                cancelPress(on: itemViews[primary])
                var positions: [UUID: CGPoint] = [:]
                for id in origins.keys { if let rect = boardRect(id) { positions[id] = rect.origin } }
                // Grid snapping settles with a short spring.
                if parent.snap {
                    for (id, position) in positions {
                        let snapped = CGPoint(x: (position.x / 20).rounded() * 20, y: (position.y / 20).rounded() * 20)
                        positions[id] = snapped
                        settle(id, to: snapped)
                    }
                }
                parent.move(positions, origins.count == 1 ? boardPoint(point) : nil)
                _ = primary
            case .movingGroup(let start, let id, _, _):
                cancelPress(on: groupViews[id])
                parent.moveGroup(id, CGSize(width: (point.x - start.x) / effective, height: (point.y - start.y) / effective))
            case .resizing(let start, let id, let frame):
                parent.resizeGroup(id, CGSize(width: max(160, frame.width + (point.x - start.x) / effective), height: max(100, frame.height + (point.y - start.y) / effective)))
            case .marquee:
                marqueeLayer.path = nil
            case .connecting(let from):
                connectLayer.path = nil
                let local = content.convert(point, from: self)
                if let target = itemViews.first(where: { $0.key != from && $0.value.frame.contains(local) })?.key { parent.connect(from, target) }
            default: break
            }
        }

        /// The card's own (SwiftUI) press began with the mouse down; a drag took the rest of the
        /// click, so end that press away from the card (no tap, no stuck button).
        private func cancelPress(on view: NSView?) {
            guard let view, let window else { return }
            if let up = NSEvent.mouseEvent(with: .leftMouseUp, location: CGPoint(x: -10000, y: -10000), modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                                           windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 0) {
                view.mouseUp(with: up)
            }
        }

        /// A short spring into place (a card let go between grid lines).
        private func settle(_ id: UUID, to position: CGPoint) {
            guard let view = itemViews[id] else { return }
            let target = CGPoint(x: position.x * scale, y: position.y * scale)
            guard !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion else { view.setFrameOrigin(target); return }
            NSAnimationContext.runAnimationGroup { context in
                context.duration = 0.22
                context.timingFunction = CAMediaTimingFunction(controlPoints: 0.2, 1.35, 0.4, 1)   // a little overshoot
                view.animator().setFrameOrigin(target)
            }
        }

        // MARK: Snapping and guides

        /// Snaps a card's edges and centre to other cards' and stacks' (within a few points on
        /// screen); returns the snapped rect and the guide lines to show (board units).
        private func snapping(_ rect: CGRect, ignoring: Set<UUID>) -> (CGRect, [(CGPoint, CGPoint)]) {
            guard let parent else { return (rect, []) }
            let threshold = 6 / effective
            let others = parent.items.filter { !ignoring.contains($0.id) }.compactMap { boardRect($0.id) }
            var dx: CGFloat?, dy: CGFloat?
            var guideX: CGFloat?, guideY: CGFloat?
            let xs = [rect.minX, rect.midX, rect.maxX], ys = [rect.minY, rect.midY, rect.maxY]
            for other in others {
                for target in [other.minX, other.midX, other.maxX] {
                    for x in xs where abs(target - x) < threshold && abs(target - x) < abs(dx ?? .infinity) { dx = target - x; guideX = target }
                }
                for target in [other.minY, other.midY, other.maxY] {
                    for y in ys where abs(target - y) < threshold && abs(target - y) < abs(dy ?? .infinity) { dy = target - y; guideY = target }
                }
            }
            let snapped = rect.offsetBy(dx: dx ?? 0, dy: dy ?? 0)
            var guides: [(CGPoint, CGPoint)] = []
            if let guideX { guides.append((CGPoint(x: guideX, y: snapped.minY - 400), CGPoint(x: guideX, y: snapped.maxY + 400))) }
            if let guideY { guides.append((CGPoint(x: snapped.minX - 400, y: guideY), CGPoint(x: snapped.maxX + 400, y: guideY))) }
            return (snapped, guides)
        }

        private func showGuides(_ guides: [(CGPoint, CGPoint)]) {
            let path = CGMutablePath()
            for (a, b) in guides {
                path.move(to: CGPoint(x: a.x * effective + pan.x, y: a.y * effective + pan.y))
                path.addLine(to: CGPoint(x: b.x * effective + pan.x, y: b.y * effective + pan.y))
            }
            CATransaction.begin(); CATransaction.setDisableActions(true)
            guideLayer.path = guides.isEmpty ? nil : path
            CATransaction.commit()
        }

        // MARK: Zoom

        /// Pinch or ⌘-scroll: the drawn board scales at once, about the pointer; when the gesture
        /// ends, the cards are drawn again, sharp, at the new zoom.
        private func zoom(by factor: CGFloat, at point: CGPoint, ended: Bool) {
            let next = BoardZoom.clamped(Double(scale * liveZoom * factor))
            let applied = next / (scale * liveZoom)
            if applied != 1 {
                pan = CGPoint(x: point.x - (point.x - pan.x) * applied, y: point.y - (point.y - pan.y) * applied)
                liveZoom *= applied
                layoutContent()
                hideHandle()
            }
            if ended { commitZoom() }
        }

        private func scheduleZoomCommit() {
            zoomCommit?.cancel()
            let work = DispatchWorkItem { [weak self] in self?.commitZoom() }
            zoomCommit = work
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.25, execute: work)
        }

        private func commitZoom() {
            zoomCommit?.cancel(); zoomCommit = nil
            guard liveZoom != 1, let parent else { return }
            let target = scale * liveZoom
            drawnScale = scale
            pendingScale = target
            parent.zoomTo(target)   // SwiftUI draws the cards at the new size; apply() then drops the live scaling.
        }

        // MARK: The connect handle

        private func hover(at point: CGPoint) {
            guard gesture == nil else { return }
            if case .item(let id) = target(at: point) {
                hoveredItem = id
                guard let view = itemViews[id] else { return }
                let rect = convert(view.frame, from: content)
                connectHandle.frame = CGRect(x: rect.maxX - 2, y: rect.midY - 11, width: 22, height: 22)
                connectHandle.isHidden = false
            } else if !connectHandle.frame.insetBy(dx: -6, dy: -6).contains(point) {
                hideHandle()
            }
        }
        private func hideHandle() { connectHandle.isHidden = true; if gesture == nil { hoveredItem = nil } }
    }

    final class FlippedView: NSView { override var isFlipped: Bool { true } }
}
