#import <Foundation/Foundation.h>
#import <CoreGraphics/CoreGraphics.h>
#import <ImageIO/ImageIO.h>

bool notebauer_gray_image(const char *source, const char *destination) {
    @autoreleasepool {
        NSURL *input = [NSURL fileURLWithFileSystemRepresentation:source isDirectory:NO relativeToURL:nil];
        CGImageSourceRef reader = CGImageSourceCreateWithURL((__bridge CFURLRef)input, NULL);
        if (!reader) return false;
        CGImageRef image = CGImageSourceCreateImageAtIndex(reader, 0, NULL);
        CFRelease(reader);
        if (!image) return false;
        size_t width = CGImageGetWidth(image), height = CGImageGetHeight(image);
        CGColorSpaceRef space = CGColorSpaceCreateDeviceGray();
        CGContextRef context = CGBitmapContextCreate(NULL, width, height, 8, 0, space, (CGBitmapInfo)kCGImageAlphaNone);
        CGColorSpaceRelease(space);
        if (!context) {
            CGImageRelease(image);
            return false;
        }
        CGRect bounds = CGRectMake(0, 0, width, height);
        CGContextSetGrayFillColor(context, 1, 1);
        CGContextFillRect(context, bounds);
        CGContextDrawImage(context, bounds, image);
        CGImageRelease(image);
        CGImageRef gray = CGBitmapContextCreateImage(context);
        CGContextRelease(context);
        if (!gray) return false;
        NSURL *output = [NSURL fileURLWithFileSystemRepresentation:destination isDirectory:NO relativeToURL:nil];
        CGImageDestinationRef writer = CGImageDestinationCreateWithURL((__bridge CFURLRef)output, CFSTR("public.png"), 1, NULL);
        bool written = false;
        if (writer) {
            CGImageDestinationAddImage(writer, gray, NULL);
            written = CGImageDestinationFinalize(writer);
            CFRelease(writer);
        }
        CGImageRelease(gray);
        return written;
    }
}
