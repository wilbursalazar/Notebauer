#import <AppKit/AppKit.h>
#import <WebKit/WebKit.h>
#import <objc/runtime.h>

// Finder drops for the main window. Tauri's own drop handler accepts every drag, which swallows
// the HTML5 drags the library, stacks and Research use, so it stays off. Instead the web view's
// performDragOperation: is wrapped: a drag that comes from another app with file URLs is taken here
// and its paths go to the page; any other drag goes on to WebKit unchanged.

typedef void (*NotebauerFileDrop)(const char *paths, double x, double y, double width);
static NotebauerFileDrop dropCallback;
static BOOL (*originalPerform)(id, SEL, id<NSDraggingInfo>);

static NSArray<NSString *> *droppedPaths(id<NSDraggingInfo> info) {
    if (info.draggingSource != nil) return @[];
    NSArray<NSURL *> *urls = [info.draggingPasteboard readObjectsForClasses:@[NSURL.class]
        options:@{NSPasteboardURLReadingFileURLsOnlyKey: @YES}];
    NSMutableArray<NSString *> *paths = [NSMutableArray array];
    for (NSURL *url in urls) if (url.isFileURL && url.path.length) [paths addObject:url.path];
    return paths;
}

static BOOL notebauerPerform(id self, SEL _cmd, id<NSDraggingInfo> info) {
    NSArray<NSString *> *paths = droppedPaths(info);
    if (!paths.count || !dropCallback) return originalPerform(self, _cmd, info);
    NSView *view = self;
    NSPoint point = [view convertPoint:info.draggingLocation fromView:nil];
    if (!view.isFlipped) point.y = NSHeight(view.bounds) - point.y;
    // Let the page see the drag end, as it would after an ordinary drop.
    if ([view respondsToSelector:@selector(draggingExited:)]) [(id)view draggingExited:info];
    dropCallback([[paths componentsJoinedByString:@"\n"] UTF8String], point.x, point.y, NSWidth(view.bounds));
    return YES;
}

static WKWebView *findWebView(NSView *view) {
    if ([view isKindOfClass:WKWebView.class]) return (WKWebView *)view;
    for (NSView *child in view.subviews) {
        WKWebView *found = findWebView(child);
        if (found) return found;
    }
    return nil;
}

bool notebauer_file_drops(void *handle, NotebauerFileDrop callback) {
    NSWindow *window = (__bridge NSWindow *)handle;
    WKWebView *webView = findWebView(window.contentView);
    if (!webView) return false;
    dropCallback = callback;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        Method method = class_getInstanceMethod(object_getClass(webView), @selector(performDragOperation:));
        originalPerform = (BOOL (*)(id, SEL, id<NSDraggingInfo>))method_setImplementation(method, (IMP)notebauerPerform);
    });
    return true;
}
