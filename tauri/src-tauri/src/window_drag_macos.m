#import <AppKit/AppKit.h>
#include <string.h>

// macOS title-bar dragging for the main window's overlay title bar.
//
// Tauri's start_dragging and an async command both reach AppKit after the mouse-down has been
// dispatched, too late to start a drag (tao finds no current event; button-state polling missed
// a held, synthesized press). Instead, a local event monitor sees each left mouse-down
// synchronously, before the web view. A press inside the title bar but outside its controls
// starts the system drag with that real event (or, on a double-click, the user's title-bar
// double-click action), and the web view does not receive it. Every other event passes through.
// The page reports the bar and its control rectangles (web view points, top-left origin).

static __weak NSWindow *regionWindow = nil;
static NSRect regionBar;
static NSRect regionControls[96];
static NSInteger regionControlCount = 0;
static id regionMonitor = nil;

static BOOL inDragRegion(NSPoint point) {
    if (!NSPointInRect(point, regionBar)) return NO;
    for (NSInteger index = 0; index < regionControlCount; index++) {
        if (NSPointInRect(point, regionControls[index])) return NO;
    }
    return YES;
}

static void titleBarDoubleClick(NSWindow *window) {
    NSString *action = [[NSUserDefaults standardUserDefaults] stringForKey:@"AppleActionOnDoubleClick"];
    if ([action isEqualToString:@"Minimize"]) [window performMiniaturize:nil];
    else if (![action isEqualToString:@"None"]) [window performZoom:nil];
}

// rects: (x, y, width, height) for the bar, then each control. Main thread only.
void notebauer_set_title_drag_region(void *handle, const double *rects, size_t count) {
    @autoreleasepool {
        NSWindow *window = (__bridge NSWindow *)handle;
        if (!window || count == 0 || !rects) { regionWindow = nil; return; }
        regionWindow = window;
        regionBar = NSMakeRect(rects[0], rects[1], rects[2], rects[3]);
        regionControlCount = (NSInteger)MIN(count - 1, (size_t)96);
        for (NSInteger index = 0; index < regionControlCount; index++) {
            const double *rect = rects + 4 * (index + 1);
            regionControls[index] = NSMakeRect(rect[0], rect[1], rect[2], rect[3]);
        }
        if (regionMonitor) return;
        regionMonitor = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskLeftMouseDown handler:^NSEvent *(NSEvent *event) {
            NSWindow *target = regionWindow;
            if (!target || event.window != target) return event;
            if (event.modifierFlags & NSEventModifierFlagControl) return event; // Control-click is a context click
            NSView *content = target.contentView;
            NSPoint point = [content convertPoint:event.locationInWindow fromView:nil];
            if (!content.isFlipped) point.y = NSHeight(content.bounds) - point.y;
            if (!inDragRegion(point)) return event;
            if (event.clickCount == 2) titleBarDoubleClick(target);
            else if (event.clickCount == 1) [target performWindowDragWithEvent:event];
            return nil;
        }];
    }
}
