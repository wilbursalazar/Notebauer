#import <Foundation/Foundation.h>
#include <string.h>

// Moves a file to the Trash (Finder's Put Back works). On failure, copies the reason into `error`.
bool notebauer_trash(const char *path, char *error, size_t length) {
    @autoreleasepool {
        NSURL *url = [NSURL fileURLWithFileSystemRepresentation:path isDirectory:NO relativeToURL:nil];
        NSError *failure = nil;
        if ([[NSFileManager defaultManager] trashItemAtURL:url resultingItemURL:nil error:&failure]) return true;
        const char *reason = failure.localizedDescription.UTF8String ?: "Could not move the card to the Trash.";
        if (length > 0) {
            strncpy(error, reason, length - 1);
            error[length - 1] = 0;
        }
        return false;
    }
}
