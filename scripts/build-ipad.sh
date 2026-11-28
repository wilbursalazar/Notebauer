#!/bin/bash
# Builds Kaster for iPad and runs it in the iPad Simulator.
#
#   scripts/build-ipad.sh            build, install and launch in the Simulator
#   scripts/build-ipad.sh build      build only
#   scripts/build-ipad.sh vault      also copy Examples/Four Card Methods into the Simulator as a test vault
#
# The Xcode project is generated from KasterPad/project.yml (XcodeGen) and never committed.
# Build files stay in the external drive's Kaster Build folder (KASTER_BUILD to change it).
# For a real iPad over the cable, use KasterPad/install-ipad.sh.
set -euo pipefail
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BUILD="${KASTER_BUILD:-/Volumes/Extreme SSD/99. Kaster Build}"
DEVICE="${KASTER_SIMULATOR:-iPad Pro 13-inch (M5)}"
BUNDLE=com.wilbursalazar.kaster.ipad
[ -d "$BUILD" ] || { echo "error: $BUILD isn't there (is the external drive connected?). Set KASTER_BUILD to build elsewhere." >&2; exit 1; }
[ -d "$BUILD/KasterTypst.xcframework" ] || "$ROOT/KasterPad/build-typst.sh"

cd "$ROOT/KasterPad" && xcodegen generate --quiet
xcodebuild -project KasterPad.xcodeproj -scheme KasterPad -configuration Debug \
    -destination "platform=iOS Simulator,name=$DEVICE" -derivedDataPath "$BUILD/xcode-sim" \
    CODE_SIGNING_ALLOWED=NO build 2>&1 | grep -E "error:|warning: .*(deprecated|unused)|BUILD (SUCCEEDED|FAILED)" | sort -u
APP="$BUILD/xcode-sim/Build/Products/Debug-iphonesimulator/Kaster.app"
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
SIMCTL_CHILD_KASTER_PAD_VAULT="${KASTER_PAD_VAULT:-Test Vault}" xcrun simctl launch "$DEVICE" "$BUNDLE"
echo "Kaster is running in the $DEVICE Simulator."
