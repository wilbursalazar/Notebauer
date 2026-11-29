#import <AppKit/AppKit.h>

// Starts a native window drag from the title bar (Swift: the window's own title bar).
// Tauri's start_dragging reaches tao after the mouse-down has been dispatched, when
// [NSApp currentEvent] is nil, and tao then does nothing (it only logs a warning). Here, with
// the left button still held, a mouse-down at the pointer stands in for the original event.
// Returns false (and does nothing) when the button is already up, so a quick click can never
// leave the window following the mouse.
bool notebauer_drag_window(void *handle) {
    @autoreleasepool {
        NSWindow *window = (__bridge NSWindow *)handle;
        if (!window || ([NSEvent pressedMouseButtons] & 1) == 0) return false;
        NSEvent *event = [NSApp currentEvent];
        if (!event || (event.type != NSEventTypeLeftMouseDown && event.type != NSEventTypeLeftMouseDragged) || event.window != window) {
            NSPoint point = [window convertPointFromScreen:[NSEvent mouseLocation]];
            event = [NSEvent mouseEventWithType:NSEventTypeLeftMouseDown location:point modifierFlags:0
                timestamp:[[NSProcessInfo processInfo] systemUptime] windowNumber:window.windowNumber context:nil
                eventNumber:0 clickCount:1 pressure:1.0];
            if (!event) return false;
        }
        [window performWindowDragWithEvent:event];
        return true;
    }
}
