#import <AppKit/AppKit.h>
#import <Carbon/Carbon.h>

extern void notebauer_open_capture(const char *text);
extern void notebauer_import_files(const char *paths);

// Match the Quick card glyph in the workspace.
static NSString *const quickAddIcon =
    @"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"1 1 18 18\" width=\"16\" height=\"16\">"
    @"<path fill=\"none\" stroke=\"black\" stroke-width=\"1.45\" stroke-linejoin=\"round\" "
    @"d=\"m10.8 2.5-6.3 8.6H9L8 17.5l7.5-9.1h-4.7Z\"/></svg>";

@interface NotebauerCapture : NSObject
@property(strong) NSStatusItem *statusItem;
- (void)quickAdd:(id)sender;
@end

@implementation NotebauerCapture
- (void)quickAdd:(id)sender {
    notebauer_open_capture(NULL);
}

- (void)sendToNotebauer:(NSPasteboard *)pasteboard userData:(NSString *)userData error:(NSString **)error {
    NSString *text = [pasteboard stringForType:NSPasteboardTypeString];
    if (!text.length) text = [pasteboard stringForType:NSPasteboardTypeURL];
    if (!text.length) text = [[NSURL URLFromPasteboard:pasteboard] absoluteString];
    if (text.length) {
        [NSApp activateIgnoringOtherApps:YES];
        notebauer_open_capture(text.UTF8String);
    } else if (error) *error = @"Select text or a link to send to Notebauer.";
}

// Finder: the selected files move into the folder shown, as if dropped on the library.
- (void)addFilesToNotebauer:(NSPasteboard *)pasteboard userData:(NSString *)userData error:(NSString **)error {
    NSArray<NSURL *> *urls = [pasteboard readObjectsForClasses:@[NSURL.class]
                                                       options:@{ NSPasteboardURLReadingFileURLsOnlyKey: @YES }];
    NSMutableArray<NSString *> *paths = [NSMutableArray array];
    for (NSURL *url in urls) if (url.path.length) [paths addObject:url.path];
    if (!paths.count) {
        if (error) *error = @"Select files to add to Notebauer.";
        return;
    }
    [NSApp activateIgnoringOtherApps:YES];
    notebauer_import_files([paths componentsJoinedByString:@"\n"].UTF8String);
}
@end

static OSStatus notebauer_capture_hotkey(EventHandlerCallRef next, EventRef event, void *context) {
    (void)next;
    (void)context;
    EventHotKeyID key;
    OSStatus result = GetEventParameter(event, kEventParamDirectObject, typeEventHotKeyID, NULL, sizeof(key), NULL, &key);
    if (result != noErr || key.signature != 'NtBr' || key.id != 1) return eventNotHandledErr;
    notebauer_open_capture(NULL);
    return noErr;
}

void notebauer_install_capture(void) {
    static NotebauerCapture *capture;
    if (capture) return;
    capture = [NotebauerCapture new];
    capture.statusItem = [NSStatusBar.systemStatusBar statusItemWithLength:NSSquareStatusItemLength];
    NSStatusBarButton *button = capture.statusItem.button;
    button.image = [[NSImage alloc] initWithData:[quickAddIcon dataUsingEncoding:NSUTF8StringEncoding]];
    if (button.image) button.image.template = YES;
    else button.title = @"Quick Add";
    button.accessibilityLabel = @"Notebauer Quick Add";
    button.toolTip = @"Notebauer Quick Add (⌃⌥Space)";
    button.target = capture;
    button.action = @selector(quickAdd:);
    NSApp.servicesProvider = capture;
    // The Services entry names its port "Notebauer" whatever the bundle is called,
    // so register under that name too, or the right-click item can't reach a running app.
    NSRegisterServicesProvider(capture, @"Notebauer");
    NSUpdateDynamicServices();

    EventTypeSpec pressed = { kEventClassKeyboard, kEventHotKeyPressed };
    InstallApplicationEventHandler(notebauer_capture_hotkey, 1, &pressed, NULL, NULL);
    EventHotKeyRef hotkey = NULL;
    RegisterEventHotKey(kVK_Space, controlKey | optionKey, (EventHotKeyID){ 'NtBr', 1 }, GetApplicationEventTarget(), 0, &hotkey);
}
