#!/bin/bash
# Builds Notebauer's Core with the built-in Typst library (for the Mac) and checks it typesets
# exactly as the bundled typst program. Build output lives on the external drive.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BUILD="${NOTEBAUER_BUILD:-/Volumes/Extreme SSD/99. Kaster Build}"
LIB="$BUILD/typst-target/aarch64-apple-darwin/release"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/notebauer-typst-check.XXXXXX")"; trap 'rm -rf "$WORK"' EXIT
FLAGS=(-target arm64-apple-macos13.0 -module-cache-path "$WORK/cache" -I "$ROOT/Native/KasterTypst/include")
swiftc "${FLAGS[@]}" -parse-as-library -enable-testing -module-name NotebauerCore -emit-module -emit-module-path "$WORK/NotebauerCore.swiftmodule" \
  -emit-library -static -o "$WORK/libNotebauerCore.a" "$ROOT"/Sources/Core/*.swift
swiftc "${FLAGS[@]}" -I "$WORK" -L "$WORK" -lNotebauerCore -L "$LIB" -lkaster_typst \
  "$ROOT/Native/KasterTypst/check/main.swift" -o "$WORK/check"
"$WORK/check" "$ROOT/Resources/Typst/packages" "$(command -v typst)"
