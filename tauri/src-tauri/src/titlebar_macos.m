#import <AppKit/AppKit.h>

static __weak NSWindow *titleWindow;
static __weak NSWindow *dragWindow;
static NSArray<NSValue *> *dragRegions;
static NSPoint dragOrigin;
static NSPoint pressLocation;

void notebauer_title_drag_regions(void *handle, const double *rectangles, size_t count) {
    NSWindow *window = (__bridge NSWindow *)handle;
    titleWindow = window;
    NSMutableArray<NSValue *> *regions = [NSMutableArray arrayWithCapacity:count];
    for (size_t index = 0; index < count; index++) {
        const double *rect = rectangles + 4 * index;
        [regions addObject:[NSValue valueWithRect:NSMakeRect(rect[0], rect[1], rect[2], rect[3])]];
    }
    dragRegions = regions;

    static dispatch_once_t once;
    dispatch_once(&once, ^{
        NSEventMask mask = NSEventMaskLeftMouseDown | NSEventMaskLeftMouseDragged | NSEventMaskLeftMouseUp;
        [NSEvent addLocalMonitorForEventsMatchingMask:mask handler:^NSEvent *(NSEvent *event) {
            NSWindow *target = titleWindow;
            if (!target || event.window != target || (target.styleMask & NSWindowStyleMaskFullScreen)) return event;
            if (event.type == NSEventTypeLeftMouseDown) {
                dragWindow = nil;
                if (event.modifierFlags & NSEventModifierFlagControl) return event;
                NSView *content = target.contentView;
                NSPoint point = [content convertPoint:event.locationInWindow fromView:nil];
                if (!content.isFlipped) point.y = NSHeight(content.bounds) - point.y;
                for (NSValue *region in dragRegions) {
                    if (!NSPointInRect(point, region.rectValue)) continue;
                    if (event.clickCount == 2) {
                        NSString *action = [NSUserDefaults.standardUserDefaults stringForKey:@"AppleActionOnDoubleClick"];
                        if ([action isEqualToString:@"Minimize"]) [target performMiniaturize:nil];
                        else if (![action isEqualToString:@"None"]) [target performZoom:nil];
                    } else {
                        dragWindow = target;
                        dragOrigin = target.frame.origin;
                        pressLocation = [target convertPointToScreen:event.locationInWindow];
                    }
                    return nil;
                }
            } else if (dragWindow == target) {
                if (event.type == NSEventTypeLeftMouseUp) dragWindow = nil;
                else {
                    NSPoint pointer = [target convertPointToScreen:event.locationInWindow];
                    [target setFrameOrigin:NSMakePoint(dragOrigin.x + pointer.x - pressLocation.x,
                                                       dragOrigin.y + pointer.y - pressLocation.y)];
                }
                return nil;
            }
            return event;
        }];
    });
}
