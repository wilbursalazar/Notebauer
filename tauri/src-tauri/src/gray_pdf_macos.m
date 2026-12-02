#import <Foundation/Foundation.h>
#import <CoreGraphics/CoreGraphics.h>
#import <PDFKit/PDFKit.h>
#import <Quartz/Quartz.h>

bool notebauer_gray_pdf(const char *input, const char *output) {
    @autoreleasepool {
        NSURL *sourceURL = [NSURL fileURLWithFileSystemRepresentation:input isDirectory:NO relativeToURL:nil];
        NSURL *targetURL = [NSURL fileURLWithFileSystemRepresentation:output isDirectory:NO relativeToURL:nil];
        NSURL *filterURL = [NSURL fileURLWithPath:@"/System/Library/Filters/Gray Tone.qfilter"];
        QuartzFilter *filter = [QuartzFilter quartzFilterWithURL:filterURL];
        PDFDocument *original = [[PDFDocument alloc] initWithURL:sourceURL];
        CGPDFDocumentRef source = CGPDFDocumentCreateWithURL((__bridge CFURLRef)sourceURL);
        if (!filter || !source || !original.pageCount) {
            if (source) CGPDFDocumentRelease(source);
            return false;
        }
        NSMutableData *data = [NSMutableData data];
        CGDataConsumerRef consumer = CGDataConsumerCreateWithCFData((__bridge CFMutableDataRef)data);
        if (!consumer) {
            CGPDFDocumentRelease(source);
            return false;
        }
        CGRect first = CGPDFPageGetBoxRect(CGPDFDocumentGetPage(source, 1), kCGPDFMediaBox);
        CGContextRef context = CGPDFContextCreate(consumer, &first, NULL);
        CGDataConsumerRelease(consumer);
        if (!context) {
            CGPDFDocumentRelease(source);
            return false;
        }
        if (![filter applyToContext:context]) {
            CGContextRelease(context);
            CGPDFDocumentRelease(source);
            return false;
        }
        for (size_t index = 1; index <= CGPDFDocumentGetNumberOfPages(source); index++) {
            CGPDFPageRef page = CGPDFDocumentGetPage(source, index);
            if (!page) continue;
            CGRect media = CGPDFPageGetBoxRect(page, kCGPDFMediaBox);
            NSDictionary *info = @{ (__bridge NSString *)kCGPDFContextMediaBox: [NSData dataWithBytes:&media length:sizeof media] };
            CGPDFContextBeginPage(context, (__bridge CFDictionaryRef)info);
            CGContextDrawPDFPage(context, page);
            CGPDFContextEndPage(context);
        }
        [filter removeFromContext:context];
        CGPDFContextClose(context);
        CGContextRelease(context);
        CGPDFDocumentRelease(source);

        PDFDocument *gray = [[PDFDocument alloc] initWithData:data];
        if (gray.pageCount != original.pageCount) return false;
        for (NSUInteger index = 0; index < original.pageCount; index++) {
            PDFPage *to = [gray pageAtIndex:index];
            for (PDFAnnotation *annotation in [original pageAtIndex:index].annotations) {
                if (![annotation.action isKindOfClass:[PDFActionURL class]]) continue;
                NSURL *url = ((PDFActionURL *)annotation.action).URL;
                if (!url) continue;
                PDFAnnotation *link = [[PDFAnnotation alloc] initWithBounds:annotation.bounds forType:PDFAnnotationSubtypeLink withProperties:nil];
                link.action = [[PDFActionURL alloc] initWithURL:url];
                [to addAnnotation:link];
            }
        }
        return [gray writeToURL:targetURL];
    }
}
