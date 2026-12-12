#!/bin/bash
# Render the SVG master to a macOS icon and a 1024-pixel PNG.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TEMP="$(mktemp -d "${TMPDIR:-/tmp}/notebauer-icon.XXXXXX")"
trap 'rm -rf "$TEMP"' EXIT
ICONSET="$TEMP/AppIcon.iconset"
mkdir -p "$ICONSET"

for size in 16 32 128 256 512; do
    rsvg-convert -w "$size" -h "$size" "$ROOT/Resources/AppIcon.svg" \
        -o "$ICONSET/icon_${size}x${size}.png"
    retina=$((size * 2))
    rsvg-convert -w "$retina" -h "$retina" "$ROOT/Resources/AppIcon.svg" \
        -o "$ICONSET/icon_${size}x${size}@2x.png"
done

iconutil -c icns "$ICONSET" -o "$ROOT/Resources/AppIcon.icns"
cp "$ICONSET/icon_512x512@2x.png" "$ROOT/Resources/Icon.png"
