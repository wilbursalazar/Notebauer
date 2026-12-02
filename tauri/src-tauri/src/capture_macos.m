#import <AppKit/AppKit.h>
#import <Carbon/Carbon.h>

extern void notebauer_open_capture(const char *text);

// UXWing Thunder, rendered as a monochrome menu-bar template. https://uxwing.com/thunder-icon/
static NSString *const quickAddIcon =
    @"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 82.1 122.88\" width=\"13\" height=\"15\">"
    @"<path fill-rule=\"evenodd\" d=\"M19.62,0h50.2l-17.5,33.88L82.1,34.4L9.53,122.88l13.96-58.21"
    @"L0,64.67L19.62,0z M13.92,53.48l14.65-41.7h22.75L39.49,43.53l17.85,0.3L27.31,88.79"
    @"l8.95-35.31L13.92,53.48z\"/></svg>";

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
    if (text.length) notebauer_open_capture(text.UTF8String);
    else if (error) *error = @"Select text to send to Notebauer.";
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
    NSUpdateDynamicServices();

    EventTypeSpec pressed = { kEventClassKeyboard, kEventHotKeyPressed };
    InstallApplicationEventHandler(notebauer_capture_hotkey, 1, &pressed, NULL, NULL);
    EventHotKeyRef hotkey = NULL;
    RegisterEventHotKey(kVK_Space, controlKey | optionKey, (EventHotKeyID){ 'NtBr', 1 }, GetApplicationEventTarget(), 0, &hotkey);
}
