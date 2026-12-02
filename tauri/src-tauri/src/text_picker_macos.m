#import <AppKit/AppKit.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#include <string.h>

char *notebauer_pick_plain_text(const char *folder) {
    @autoreleasepool {
        NSOpenPanel *panel = [NSOpenPanel openPanel];
        panel.title = @"Open File Beside";
        panel.directoryURL = [NSURL fileURLWithFileSystemRepresentation:folder isDirectory:YES relativeToURL:nil];
        UTType *markdown = [UTType typeWithFilenameExtension:@"md"];
        panel.allowedContentTypes = markdown ? @[UTTypePlainText, markdown] : @[UTTypePlainText];
        panel.allowsMultipleSelection = NO;
        if ([panel runModal] != NSModalResponseOK) return NULL;
        const char *path = panel.URL.fileSystemRepresentation;
        return path ? strdup(path) : NULL;
    }
}
