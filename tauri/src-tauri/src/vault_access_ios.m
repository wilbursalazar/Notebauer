#import <UIKit/UIKit.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#include <stdint.h>

typedef void (*VaultReply)(uintptr_t token, const char *path, const char *error);
static NSString *const NotebauerBookmarkKey = @"notebauerVaultBookmark";
static NSURL *activeVault;
static NSURL *pendingVault;
static NSData *pendingBookmark;

static void offerVault(NSURL *url, VaultReply reply, uintptr_t token) {
    if (!url.isFileURL || ![url startAccessingSecurityScopedResource]) {
        reply(token, NULL, "Could not access this folder. Choose it again in Files.");
        return;
    }
    NSError *error = nil;
    NSData *bookmark = [url bookmarkDataWithOptions:0 includingResourceValuesForKeys:nil
                                     relativeToURL:nil error:&error];
    if (!bookmark) {
        [url stopAccessingSecurityScopedResource];
        reply(token, NULL, error.localizedDescription.UTF8String ?: "Could not remember this folder.");
        return;
    }
    pendingVault = url;
    pendingBookmark = bookmark;
    reply(token, url.fileSystemRepresentation, NULL);
}

@interface NotebauerFolderPicker : NSObject <UIDocumentPickerDelegate>
@property (nonatomic) uintptr_t token;
@property (nonatomic) VaultReply reply;
@end

static NotebauerFolderPicker *folderPicker;

@implementation NotebauerFolderPicker
- (void)documentPicker:(UIDocumentPickerViewController *)controller didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls {
    VaultReply callback = self.reply;
    uintptr_t token = self.token;
    folderPicker = nil;
    if (urls.firstObject) offerVault(urls.firstObject, callback, token);
    else callback(token, NULL, NULL);
}

- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)controller {
    VaultReply callback = self.reply;
    uintptr_t token = self.token;
    folderPicker = nil;
    callback(token, NULL, NULL);
}
@end

static UIViewController *presenter(void) {
    for (UIScene *scene in UIApplication.sharedApplication.connectedScenes) {
        if (![scene isKindOfClass:UIWindowScene.class] || scene.activationState == UISceneActivationStateBackground) continue;
        for (UIWindow *window in ((UIWindowScene *)scene).windows) {
            if (!window.isKeyWindow) continue;
            UIViewController *controller = window.rootViewController;
            while (controller.presentedViewController) controller = controller.presentedViewController;
            if (controller) return controller;
        }
    }
    return nil;
}

void notebauer_ios_request_vault(BOOL choose, uintptr_t token, VaultReply reply) {
    dispatch_async(dispatch_get_main_queue(), ^{
        if (folderPicker || pendingVault) {
            reply(token, NULL, "A vault folder is already being opened.");
            return;
        }
        if (!choose) {
            NSData *bookmark = [NSUserDefaults.standardUserDefaults dataForKey:NotebauerBookmarkKey];
            if (!bookmark) {
                reply(token, NULL, NULL);
                return;
            }
            BOOL stale = NO;
            NSError *error = nil;
            NSURL *url = [NSURL URLByResolvingBookmarkData:bookmark options:0 relativeToURL:nil
                                   bookmarkDataIsStale:&stale error:&error];
            if (url) offerVault(url, reply, token);
            else reply(token, NULL, "Choose your vault folder again in Files.");
            return;
        }
        UIViewController *controller = presenter();
        if (!controller) {
            reply(token, NULL, "Notebauer's window is unavailable.");
            return;
        }
        folderPicker = [NotebauerFolderPicker new];
        folderPicker.token = token;
        folderPicker.reply = reply;
        UIDocumentPickerViewController *picker = [[UIDocumentPickerViewController alloc]
            initForOpeningContentTypes:@[UTTypeFolder] asCopy:NO];
        picker.delegate = folderPicker;
        [controller presentViewController:picker animated:YES completion:nil];
    });
}

void notebauer_ios_finish_vault(BOOL accept) {
    dispatch_async(dispatch_get_main_queue(), ^{
        if (!pendingVault) return;
        if (accept) {
            [activeVault stopAccessingSecurityScopedResource];
            activeVault = pendingVault;
            [NSUserDefaults.standardUserDefaults setObject:pendingBookmark forKey:NotebauerBookmarkKey];
            NSURL *root = activeVault;
            dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
                if (![root startAccessingSecurityScopedResource]) return;
                NSFileManager *files = NSFileManager.defaultManager;
                NSDirectoryEnumerator *urls = [files enumeratorAtURL:root includingPropertiesForKeys:nil
                                                             options:NSDirectoryEnumerationSkipsPackageDescendants errorHandler:nil];
                for (NSURL *url in urls) {
                    NSString *name = url.lastPathComponent;
                    if (name.length <= 8 || ![name hasPrefix:@"."] || ![name hasSuffix:@".icloud"]) continue;
                    NSString *original = [name substringWithRange:NSMakeRange(1, name.length - 8)];
                    NSURL *item = [url.URLByDeletingLastPathComponent URLByAppendingPathComponent:original];
                    [files startDownloadingUbiquitousItemAtURL:item error:nil];
                }
                [root stopAccessingSecurityScopedResource];
            });
        } else {
            [pendingVault stopAccessingSecurityScopedResource];
        }
        pendingVault = nil;
        pendingBookmark = nil;
    });
}
