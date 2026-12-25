package com.notebauer.universal.preview;

import android.content.Intent;
import android.graphics.pdf.PdfRenderer;
import android.net.Uri;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;
import android.print.PrintJob;
import android.print.PrintJobInfo;
import android.print.PrintManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;

@CapacitorPlugin(name = "NotebauerPrint")
public class NotebauerPrintPlugin extends Plugin {
    @PluginMethod
    public void print(PluginCall call) {
        String uri = call.getString("uri", "");
        double width = call.getDouble("width", 0.0);
        double height = call.getDouble("height", 0.0);
        Uri url = Uri.parse(uri);
        if (!"file".equals(url.getScheme()) || url.getPath() == null || width <= 0 || height <= 0) {
            call.reject("Could not open the PDF for printing.");
            return;
        }
        try {
            File folder = new File(getContext().getCacheDir(), "NotebauerPrint").getCanonicalFile();
            File pdf = new File(url.getPath()).getCanonicalFile();
            if (!pdf.getPath().startsWith(folder.getPath() + File.separator) || !pdf.isFile()) {
                call.reject("Could not open the PDF for printing.");
                return;
            }
            final int pageCount;
            try (ParcelFileDescriptor source = ParcelFileDescriptor.open(pdf, ParcelFileDescriptor.MODE_READ_ONLY);
                 PdfRenderer document = new PdfRenderer(source)) {
                pageCount = document.getPageCount();
            }
            String title = call.getString("title", "Notebauer");
            PrintAttributes.MediaSize size = width == 8.5 && height == 11
                ? PrintAttributes.MediaSize.NA_LETTER
                : new PrintAttributes.MediaSize("NOTEB_CARD", Math.round(Math.min(width, height)) + " × " + Math.round(Math.max(width, height)) + " in card",
                    (int) Math.round(width * 1000), (int) Math.round(height * 1000));
            PrintAttributes attributes = new PrintAttributes.Builder().setMediaSize(size).build();
            getActivity().runOnUiThread(() -> {
                try {
                    PrintManager manager = getActivity().getSystemService(PrintManager.class);
                    PDFDocument adapter = new PDFDocument(call, pdf, title, pageCount);
                    adapter.job = manager.print(title, adapter, attributes);
                    if (adapter.job == null) call.reject("Could not show the print dialog.");
                } catch (RuntimeException exception) {
                    call.reject("Could not show the print dialog.", exception);
                }
            });
        } catch (IOException | RuntimeException exception) {
            call.reject("Could not open the PDF for printing.", exception);
        }
    }

    @PluginMethod
    public void openExternal(PluginCall call) {
        Uri url = Uri.parse(call.getString("url", ""));
        String scheme = url.getScheme();
        if (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme) && !"zotero".equalsIgnoreCase(scheme)) {
            call.reject("This link is unsupported.");
            return;
        }
        try {
            getActivity().startActivity(new Intent(Intent.ACTION_VIEW, url));
            call.resolve();
        } catch (RuntimeException exception) {
            call.reject("No app could open this link.", exception);
        }
    }

    private static class PDFDocument extends PrintDocumentAdapter {
        private final PluginCall call;
        private final File pdf;
        private final String title;
        private final int pageCount;
        private PrintJob job;
        private volatile boolean written;

        PDFDocument(PluginCall call, File pdf, String title, int pageCount) {
            this.call = call;
            this.pdf = pdf;
            this.title = title;
            this.pageCount = pageCount;
        }

        @Override
        public void onLayout(PrintAttributes previous, PrintAttributes current, CancellationSignal signal,
                             LayoutResultCallback callback, Bundle extras) {
            if (signal.isCanceled()) {
                callback.onLayoutCancelled();
                return;
            }
            PrintDocumentInfo info = new PrintDocumentInfo.Builder(title + ".pdf")
                .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
                .setPageCount(pageCount)
                .build();
            callback.onLayoutFinished(info, !current.equals(previous));
        }

        @Override
        public void onWrite(PageRange[] pages, ParcelFileDescriptor destination, CancellationSignal signal,
                            WriteResultCallback callback) {
            new Thread(() -> {
                try (FileInputStream input = new FileInputStream(pdf);
                     ParcelFileDescriptor.AutoCloseOutputStream output = new ParcelFileDescriptor.AutoCloseOutputStream(destination)) {
                    byte[] buffer = new byte[32768];
                    int length;
                    while (!signal.isCanceled() && (length = input.read(buffer)) != -1) {
                        output.write(buffer, 0, length);
                    }
                    output.flush();
                } catch (IOException exception) {
                    callback.onWriteFailed("Could not read the PDF.");
                    return;
                }
                if (signal.isCanceled()) {
                    callback.onWriteCancelled();
                } else {
                    written = true;
                    callback.onWriteFinished(new PageRange[] { new PageRange(0, pageCount - 1) });
                }
            }, "Notebauer PDF").start();
        }

        @Override
        public void onFinish() {
            JSObject result = new JSObject();
            int state = job == null ? PrintJobInfo.STATE_CANCELED : job.getInfo().getState();
            result.put("printed", written && (state == PrintJobInfo.STATE_QUEUED || state == PrintJobInfo.STATE_STARTED
                || state == PrintJobInfo.STATE_BLOCKED || state == PrintJobInfo.STATE_COMPLETED));
            call.resolve(result);
        }
    }
}
