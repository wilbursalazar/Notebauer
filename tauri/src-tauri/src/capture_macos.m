#import <AppKit/AppKit.h>
#import <Carbon/Carbon.h>

extern void notebauer_open_capture(const char *text);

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
    button.image = [NSImage imageWithSystemSymbolName:@"bolt.fill" accessibilityDescription:@"Notebauer Quick Add"];
    if (button.image) button.image.template = YES;
    else button.title = @"ϟ";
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
