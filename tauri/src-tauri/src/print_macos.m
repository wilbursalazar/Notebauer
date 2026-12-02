#import <AppKit/AppKit.h>
#import <PDFKit/PDFKit.h>

void notebauer_default_paper(double *width, double *height) {
    NSSize size = NSPrintInfo.sharedPrintInfo.paperSize;
    *width = size.width;
    *height = size.height;
}

static NSPrintOperation *cardPrintOperation(PDFDocument *document) {
    PDFPage *page = [document pageAtIndex:0];
    if (!page) return nil;

    CGSize size = [page boundsForBox:kPDFDisplayBoxMediaBox].size;
    NSPrintInfo *info = [[NSPrintInfo sharedPrintInfo] copy];
    info.paperSize = NSMakeSize(MIN(size.width, size.height), MAX(size.width, size.height));
    info.orientation = size.height >= size.width ? NSPaperOrientationPortrait : NSPaperOrientationLandscape;
    info.leftMargin = 0;
    info.rightMargin = 0;
    info.topMargin = 0;
    info.bottomMargin = 0;
    info.horizontalPagination = NSPrintingPaginationModeClip;
    info.verticalPagination = NSPrintingPaginationModeClip;
    info.horizontallyCentered = NO;
    info.verticallyCentered = NO;
    return [document printOperationForPrintInfo:info scalingMode:kPDFPrintPageScaleNone autoRotate:NO];
}

int notebauer_print_pdf(const unsigned char *bytes, size_t length) {
    @autoreleasepool {
        NSData *data = [NSData dataWithBytes:bytes length:length];
        PDFDocument *document = [[PDFDocument alloc] initWithData:data];
        NSPrintOperation *operation = cardPrintOperation(document);
        if (!operation) return -1;
        operation.showsPrintPanel = YES;
        return [operation runOperation] ? 1 : 0;
    }
}
