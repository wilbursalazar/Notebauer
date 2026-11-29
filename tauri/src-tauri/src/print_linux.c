#include <gtk/gtk.h>
#include <poppler.h>

void notebauer_default_paper(double *width, double *height) {
    GtkPaperSize *paper = gtk_paper_size_new(NULL);
    *width = gtk_paper_size_get_width(paper, GTK_UNIT_POINTS);
    *height = gtk_paper_size_get_height(paper, GTK_UNIT_POINTS);
    gtk_paper_size_free(paper);
}

static void draw_card_page(GtkPrintOperation *operation, GtkPrintContext *context, gint index, gpointer data) {
    (void)operation;
    PopplerPage *page = poppler_document_get_page(POPPLER_DOCUMENT(data), index);
    if (!page) return;
    poppler_page_render_for_printing(page, gtk_print_context_get_cairo_context(context));
    g_object_unref(page);
}

static GtkPrintOperation *card_print_operation(PopplerDocument *document) {
    gint pages = poppler_document_get_n_pages(document);
    if (!pages) return NULL;
    PopplerPage *first = poppler_document_get_page(document, 0);
    if (!first) return NULL;
    gdouble width, height;
    poppler_page_get_size(first, &width, &height);
    g_object_unref(first);

    gboolean index_card = MIN(width, height) == 216 && MAX(width, height) == 360;
    GtkPaperSize *paper = gtk_paper_size_new_custom(index_card ? "notebauer-3x5" : "notebauer-document", index_card ? "Notebauer 3 × 5 in" : "Notebauer document", MIN(width, height), MAX(width, height), GTK_UNIT_POINTS);
    GtkPageSetup *setup = gtk_page_setup_new();
    gtk_page_setup_set_paper_size(setup, paper);
    gtk_paper_size_free(paper);
    gtk_page_setup_set_orientation(setup, width > height ? GTK_PAGE_ORIENTATION_LANDSCAPE : GTK_PAGE_ORIENTATION_PORTRAIT);
    gtk_page_setup_set_left_margin(setup, 0, GTK_UNIT_POINTS);
    gtk_page_setup_set_right_margin(setup, 0, GTK_UNIT_POINTS);
    gtk_page_setup_set_top_margin(setup, 0, GTK_UNIT_POINTS);
    gtk_page_setup_set_bottom_margin(setup, 0, GTK_UNIT_POINTS);

    GtkPrintOperation *operation = gtk_print_operation_new();
    gtk_print_operation_set_job_name(operation, index_card ? "Notebauer card" : "Notebauer document");
    gtk_print_operation_set_n_pages(operation, pages);
    gtk_print_operation_set_unit(operation, GTK_UNIT_POINTS);
    gtk_print_operation_set_use_full_page(operation, TRUE);
    gtk_print_operation_set_default_page_setup(operation, setup);
    g_object_unref(setup);
    g_signal_connect(operation, "draw-page", G_CALLBACK(draw_card_page), document);
    return operation;
}

int notebauer_gtk_print_pdf(GtkWindow *parent, const unsigned char *bytes, size_t length) {
    GError *error = NULL;
    GBytes *data = g_bytes_new(bytes, length);
    PopplerDocument *document = poppler_document_new_from_bytes(data, NULL, &error);
    g_bytes_unref(data);
    if (!document) {
        if (error) g_error_free(error);
        return -1;
    }
    GtkPrintOperation *operation = card_print_operation(document);
    if (!operation) {
        g_object_unref(document);
        return -1;
    }
    GtkPrintOperationResult result = gtk_print_operation_run(operation, GTK_PRINT_OPERATION_ACTION_PRINT_DIALOG, parent, &error);
    if (error) g_error_free(error);
    g_object_unref(operation);
    g_object_unref(document);
    if (result == GTK_PRINT_OPERATION_RESULT_APPLY) return 1;
    if (result == GTK_PRINT_OPERATION_RESULT_CANCEL) return 0;
    return -1;
}
