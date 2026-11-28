// Typst built into Notebauer (see src/lib.rs).
#pragma once
#include <stddef.h>
#include <stdint.h>

/// Compiles `main` (relative to `root`) to PDF, using packages from `packages` and Typst's
/// embedded fonts. Returns 0 on success and sets *pdf/*pdf_len (free with kaster_typst_free_bytes);
/// otherwise sets *message (free with kaster_typst_free_string).
int32_t kaster_typst_compile(const char *root, const char *main, const char *packages,
                             uint8_t **pdf, size_t *pdf_len, char **message);
void kaster_typst_free_bytes(uint8_t *pdf, size_t pdf_len);
void kaster_typst_free_string(char *message);
