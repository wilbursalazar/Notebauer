#import <UIKit/UIKit.h>
#import <CoreGraphics/CoreGraphics.h>
#import <PDFKit/PDFKit.h>
#include <stdbool.h>
#include <stdint.h>

extern UIViewController *notebauer_ios_presenter(void);
typedef void (*PDFReply)(uintptr_t token, bool completed, const char *error);

@interface NotebauerPDFPreview : UIViewController
@property (nonatomic, strong) PDFDocument *document;
@end

@implementation NotebauerPDFPreview
- (void)loadView {
    PDFView *pdf = [PDFView new];
    pdf.backgroundColor = UIColor.systemGroupedBackgroundColor;
    pdf.displayMode = kPDFDisplaySinglePageContinuous;
    pdf.document = self.document;
    pdf.autoScales = YES;
    self.view = pdf;
    self.navigationItem.rightBarButtonItem = [[UIBarButtonItem alloc]
        initWithBarButtonSystemItem:UIBarButtonSystemItemDone target:self action:@selector(closePreview)];
}

- (void)closePreview {
    [self dismissViewControllerAnimated:YES completion:nil];
}
@end

void notebauer_ios_preview_pdf(const uint8_t *bytes, size_t length, const char *title, uintptr_t token, PDFReply reply) {
    NSData *data = [NSData dataWithBytes:bytes length:length];
    NSString *name = [NSString stringWithUTF8String:title];
    dispatch_async(dispatch_get_main_queue(), ^{
        UIViewController *presenter = notebauer_ios_presenter();
        if (!presenter || presenter.isBeingDismissed || presenter.isBeingPresented ||
            [presenter isKindOfClass:NotebauerPDFPreview.class]) {
            reply(token, false, "The PDF preview is unavailable right now.");
            return;
        }
        PDFDocument *document = [[PDFDocument alloc] initWithData:data];
        if (!document.pageCount || document.isLocked) {
            reply(token, false, "There are no readable pages to preview.");
            return;
        }
        NotebauerPDFPreview *preview = [NotebauerPDFPreview new];
        preview.title = name.length ? name : @"PDF Preview";
        preview.document = document;
        UINavigationController *navigation = [[UINavigationController alloc] initWithRootViewController:preview];
        navigation.modalPresentationStyle = UIModalPresentationPageSheet;
        [presenter presentViewController:navigation animated:YES completion:^{ reply(token, true, NULL); }];
    });
}

@interface NotebauerFileExporter : NSObject <UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate>
@property (nonatomic, strong) NSURL *folder;
@property (nonatomic) uintptr_t token;
@property (nonatomic) PDFReply reply;
@end

static NotebauerFileExporter *activeExport;

@implementation NotebauerFileExporter
- (void)finish:(BOOL)completed {
    if (activeExport != self) return;
    PDFReply reply = self.reply;
    uintptr_t token = self.token;
    [NSFileManager.defaultManager removeItemAtURL:self.folder error:nil];
    activeExport = nil;
    reply(token, completed, NULL);
}

- (void)documentPicker:(UIDocumentPickerViewController *)controller didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls {
    [self finish:urls.count > 0];
}

- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)controller {
    [self finish:NO];
}

- (void)presentationControllerDidDismiss:(UIPresentationController *)presentationController {
    [self finish:NO];
}
@end

static NSURL *writeTemporaryFile(NSData *data, NSString *name, NSError **error) {
    NSFileManager *files = NSFileManager.defaultManager;
    NSURL *folder = [files.temporaryDirectory URLByAppendingPathComponent:NSUUID.UUID.UUIDString isDirectory:YES];
    if (![files createDirectoryAtURL:folder withIntermediateDirectories:NO attributes:nil error:error]) return nil;
    NSURL *file = [folder URLByAppendingPathComponent:name];
    if ([data writeToURL:file options:NSDataWritingAtomic error:error]) return file;
    [files removeItemAtURL:folder error:NULL];
    return nil;
}

void notebauer_ios_export_file(const uint8_t *bytes, size_t length, const char *name, uintptr_t token, PDFReply reply) {
    NSData *data = [NSData dataWithBytes:bytes length:length];
    NSString *filename = [NSString stringWithUTF8String:name].lastPathComponent;
    dispatch_async(dispatch_get_main_queue(), ^{
        UIViewController *presenter = notebauer_ios_presenter();
        if (!presenter || activeExport || !filename.length) {
            reply(token, false, "The export sheet is unavailable.");
            return;
        }
        NSError *error = nil;
        NSURL *file = writeTemporaryFile(data, filename, &error);
        if (!file) {
            reply(token, false, error.localizedDescription.UTF8String ?: "Could not prepare the export.");
            return;
        }
        UIDocumentPickerViewController *picker = [[UIDocumentPickerViewController alloc] initForExportingURLs:@[file] asCopy:YES];
        activeExport = [NotebauerFileExporter new];
        activeExport.folder = file.URLByDeletingLastPathComponent;
        activeExport.reply = reply;
        activeExport.token = token;
        picker.delegate = activeExport;
        picker.presentationController.delegate = activeExport;
        [presenter presentViewController:picker animated:YES completion:nil];
    });
}

static BOOL sharing;

void notebauer_ios_share(const uint8_t *bytes, size_t length, const char *name, uintptr_t token, PDFReply reply) {
    NSData *data = [NSData dataWithBytes:bytes length:length];
    NSString *filename = name ? [NSString stringWithUTF8String:name].lastPathComponent : nil;
    dispatch_async(dispatch_get_main_queue(), ^{
        UIViewController *presenter = notebauer_ios_presenter();
        if (!presenter.view.window || presenter.isBeingPresented || presenter.isBeingDismissed || sharing) {
            reply(token, false, "The share sheet is unavailable.");
            return;
        }
        NSError *error = nil;
        NSURL *file = filename.length ? writeTemporaryFile(data, filename, &error) : nil;
        id item = filename.length ? file : [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
        if (!item) {
            reply(token, false, error.localizedDescription.UTF8String ?: "Could not prepare the note for sharing.");
            return;
        }
        UIActivityViewController *sheet = [[UIActivityViewController alloc] initWithActivityItems:@[item] applicationActivities:nil];
        UIPopoverPresentationController *popover = sheet.popoverPresentationController;
        UIView *view = presenter.view;
        popover.sourceView = view;
        popover.sourceRect = CGRectMake(CGRectGetMaxX(view.bounds) - 45, view.safeAreaInsets.top + 32, 1, 1);
        sheet.completionWithItemsHandler = ^(__unused UIActivityType activity, BOOL completed, __unused NSArray *items, NSError *activityError) {
            if (file) [NSFileManager.defaultManager removeItemAtURL:file.URLByDeletingLastPathComponent error:NULL];
            sharing = NO;
            reply(token, completed, activityError.localizedDescription.UTF8String);
        };
        sharing = YES;
        [presenter presentViewController:sheet animated:YES completion:nil];
    });
}

@interface NotebauerPrintPaper : NSObject <UIPrintInteractionControllerDelegate>
@property (nonatomic) CGSize size;
@end

@implementation NotebauerPrintPaper
- (UIPrintPaper *)printInteractionController:(UIPrintInteractionController *)controller choosePaper:(NSArray<UIPrintPaper *> *)papers {
    return [UIPrintPaper bestPaperForPageSize:self.size withPapersFromArray:papers];
}
@end

static BOOL printing;

void notebauer_ios_print_pdf(const uint8_t *bytes, size_t length, bool color, uintptr_t token, PDFReply reply) {
    NSData *pdf = [NSData dataWithBytes:bytes length:length];
    dispatch_async(dispatch_get_main_queue(), ^{
        UIView *view = notebauer_ios_presenter().view;
        if (!view || printing || ![UIPrintInteractionController canPrintData:pdf]) {
            reply(token, false, "The PDF print sheet is unavailable.");
            return;
        }
        CGDataProviderRef provider = CGDataProviderCreateWithCFData((__bridge CFDataRef)pdf);
        CGPDFDocumentRef document = provider ? CGPDFDocumentCreateWithProvider(provider) : NULL;
        CGPDFPageRef page = document ? CGPDFDocumentGetPage(document, 1) : NULL;
        CGSize size = page ? CGPDFPageGetBoxRect(page, kCGPDFMediaBox).size : CGSizeZero;
        if (document) CGPDFDocumentRelease(document);
        if (provider) CGDataProviderRelease(provider);
        if (size.width <= 0 || size.height <= 0) {
            reply(token, false, "The PDF has no printable page.");
            return;
        }

        UIPrintInteractionController *printer = UIPrintInteractionController.sharedPrintController;
        UIPrintInfo *info = UIPrintInfo.printInfo;
        info.jobName = @"Notebauer";
        info.outputType = color ? UIPrintInfoOutputGeneral : UIPrintInfoOutputGrayscale;
        info.orientation = size.width > size.height ? UIPrintInfoOrientationLandscape : UIPrintInfoOrientationPortrait;
        NotebauerPrintPaper *paper = [NotebauerPrintPaper new];
        paper.size = size;
        printer.delegate = paper;
        printer.printInfo = info;
        printer.printingItem = pdf;
        printing = YES;
        __block BOOL answered = NO;
        UIPrintInteractionCompletionHandler completion = ^(UIPrintInteractionController *controller, BOOL completed, NSError *error) {
            if (answered) return;
            answered = YES;
            if (controller.delegate == paper) controller.delegate = nil;
            controller.printingItem = nil;
            printing = NO;
            reply(token, completed, error.localizedDescription.UTF8String);
        };
        CGRect anchor = CGRectMake(CGRectGetMidX(view.bounds), CGRectGetMinY(view.bounds) + view.safeAreaInsets.top, 1, 1);
        if (![printer presentFromRect:anchor inView:view animated:YES completionHandler:completion] && !answered) {
            answered = YES;
            printer.delegate = nil;
            printer.printingItem = nil;
            printing = NO;
            reply(token, false, "Could not present the print sheet.");
        }
    });
}
