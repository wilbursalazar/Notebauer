#import <AppKit/AppKit.h>
#include <math.h>
#include <stdbool.h>
#include <stdint.h>

static __weak NSWindow *manuscriptWindow;
static NSRect manuscriptRegion;
static bool regionEnabled;
static double distance;
static bool opened;

enum { ScrollNormally, ConsumeSwipe, OpenParent };

uint8_t notebauer_manuscript_swipe_step(double x, double y, bool precise, bool began, bool inverted,
                                       double *travel, bool *navigated) {
    if (!precise) return ScrollNormally;
    if (began) {
        *travel = 0;
        *navigated = false;
    }
    if (fabs(x) <= 2 * fabs(y)) return ScrollNormally;
    *travel += inverted ? x : -x;
    if (*navigated || *travel <= 60) return ConsumeSwipe;
    *navigated = true;
    return OpenParent;
}

void notebauer_manuscript_scroll_region(void *handle, const double *bounds, void (*openParent)(void)) {
    manuscriptWindow = (__bridge NSWindow *)handle;
    regionEnabled = bounds != NULL;
    if (regionEnabled) manuscriptRegion = NSMakeRect(bounds[0], bounds[1], bounds[2], bounds[3]);

    static dispatch_once_t once;
    dispatch_once(&once, ^{
        [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskScrollWheel handler:^NSEvent *(NSEvent *event) {
            NSWindow *target = manuscriptWindow;
            if (!regionEnabled || !target || event.window != target) return event;
            NSView *content = target.contentView;
            NSPoint point = [content convertPoint:event.locationInWindow fromView:nil];
            if (!content.isFlipped) point.y = NSHeight(content.bounds) - point.y;
            if (!NSPointInRect(point, manuscriptRegion)) return event;

            uint8_t action = notebauer_manuscript_swipe_step(
                event.scrollingDeltaX, event.scrollingDeltaY, event.hasPreciseScrollingDeltas,
                (event.phase & NSEventPhaseBegan) != 0, event.isDirectionInvertedFromDevice, &distance, &opened);
            if (action == OpenParent) openParent();
            return action == ScrollNormally ? event : nil;
        }];
    });
}
