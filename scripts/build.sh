#!/bin/bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP="$ROOT/build/Notebauer.app"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources" "$ROOT/build/module-cache"
cp "$ROOT/Resources/Info.plist" "$APP/Contents/Info.plist"
cp "$ROOT/Resources/AppIcon.icns" "$APP/Contents/Resources/AppIcon.icns"
python3 "$ROOT/scripts/license-notices.py" bundle "$APP/Contents/Resources"
# Typst is bundled so cards typeset offline on any Mac. Set NOTEBAUER_TYPST to choose the binary.
TYPST_BIN="${NOTEBAUER_TYPST:-${KASTER_TYPST:-$(command -v typst || true)}}"
rm -rf "$APP/Contents/Resources/typst"; mkdir -p "$APP/Contents/Resources/typst"
cp -R "$ROOT/Resources/Typst/packages" "$APP/Contents/Resources/typst/packages"
cp "$ROOT/Resources/Typst/NOTICE.md" "$APP/Contents/Resources/typst/NOTICE.md"
cp "$ROOT/Downloads/Notebauer-CeTZ-source.tar.gz" "$APP/Contents/Resources/typst/"
if [ -n "$TYPST_BIN" ]; then
    # The bundled packages declare the oldest compiler they need (typst.toml "compiler");
    # an older typst would ship a Notebauer whose cards fail to typeset.
    NEED=$(grep -h '^compiler' "$ROOT"/Resources/Typst/packages/preview/*/*/typst.toml | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' \
        | sort -t. -k1,1n -k2,2n -k3,3n | tail -1)
    HAVE=$("$TYPST_BIN" --version | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -1)
    if [ "$HAVE" != "0.15.1" ]; then
        echo "error: bundled notices cover Typst 0.15.1; review and update Resources/Licenses before shipping Typst $HAVE." >&2
        exit 1
    fi
    if [ -n "$NEED" ] && [ "$(printf '%s\n%s\n' "$NEED" "$HAVE" | sort -t. -k1,1n -k2,2n -k3,3n | head -1)" != "$NEED" ]; then
        echo "error: $TYPST_BIN is typst $HAVE, but the bundled packages need $NEED or later. Update typst or set NOTEBAUER_TYPST." >&2
        exit 1
    fi
    cp -L "$TYPST_BIN" "$APP/Contents/Resources/typst/typst"; chmod 755 "$APP/Contents/Resources/typst/typst"
    echo "Bundled $("$TYPST_BIN" --version) ($(lipo -archs "$TYPST_BIN"))"
else
    echo "warning: typst not found; install it (brew install typst) or set NOTEBAUER_TYPST. Notebauer will fall back to an installed typst or the basic renderer." >&2
fi
SOURCES=("$ROOT"/Sources/Core/*.swift "$ROOT"/Sources/App/*.swift "$ROOT/Sources/Main.swift")
for ARCH in arm64 x86_64; do
    swiftc -target "$ARCH-apple-macos13.0" -module-cache-path "$ROOT/build/module-cache" -parse-as-library -O "${SOURCES[@]}" -o "$ROOT/build/Notebauer-$ARCH"
done
lipo -create "$ROOT/build/Notebauer-arm64" "$ROOT/build/Notebauer-x86_64" -output "$APP/Contents/MacOS/Notebauer"
xattr -cr "$APP"
codesign --force --deep --sign - "$APP"
echo "Built $APP"
