#!/bin/bash
# Builds Notebauer for iPad and runs it in the iPad Simulator.
#
#   scripts/build-ipad.sh            build, install and launch in the Simulator
#   scripts/build-ipad.sh build      build only
#   scripts/build-ipad.sh vault      also copy Examples/Four Card Methods into the Simulator as a test vault
#
# The Xcode project is generated from NotebauerPad/project.yml (XcodeGen) and never committed.
# Build files stay in the external drive's Notebauer Build folder (NOTEBAUER_BUILD to change it).
# For a real iPad over the cable, use NotebauerPad/install-ipad.sh.
set -euo pipefail
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BUILD="${NOTEBAUER_BUILD:-/Volumes/Extreme SSD/99. Kaster Build}"
DEVICE="${NOTEBAUER_SIMULATOR:-iPad Pro 13-inch (M5)}"
BUNDLE=com.wilbursalazar.kaster.ipad
[ -d "$BUILD" ] || { echo "error: $BUILD isn't there (is the external drive connected?). Set NOTEBAUER_BUILD to build elsewhere." >&2; exit 1; }
[ -d "$BUILD/KasterTypst.xcframework" ] || "$ROOT/NotebauerPad/build-typst.sh"

cd "$ROOT/NotebauerPad" && xcodegen generate --quiet
xcodebuild -project NotebauerPad.xcodeproj -scheme NotebauerPad -configuration Debug \
    -destination "platform=iOS Simulator,name=$DEVICE" -derivedDataPath "$BUILD/xcode-sim" \
    CODE_SIGNING_ALLOWED=NO build 2>&1 | grep -E "error:|warning: .*(deprecated|unused)|BUILD (SUCCEEDED|FAILED)" | sort -u
APP="$BUILD/xcode-sim/Build/Products/Debug-iphonesimulator/Notebauer.app"
[ -d "$APP" ] || exit 1
[ "${1:-}" = build ] && { echo "Built $APP"; exit 0; }

xcrun simctl boot "$DEVICE" 2>/dev/null || true
xcrun simctl install "$DEVICE" "$APP"
if [ "${1:-}" = vault ]; then
    DOCS="$(xcrun simctl get_app_container "$DEVICE" "$BUNDLE" data)/Documents"
    rm -rf "$DOCS/Test Vault" && mkdir -p "$DOCS" && cp -R "$ROOT/Examples/Four Card Methods" "$DOCS/Test Vault"
    echo "Copied the example vault to the Simulator (Documents/Test Vault)."
fi
xcrun simctl terminate "$DEVICE" "$BUNDLE" 2>/dev/null || true
SIMCTL_CHILD_NOTEBAUER_PAD_VAULT="${NOTEBAUER_PAD_VAULT:-Test Vault}" xcrun simctl launch "$DEVICE" "$BUNDLE"
echo "Notebauer is running in the $DEVICE Simulator."
