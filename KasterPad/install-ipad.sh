#!/bin/bash
# Builds Kaster for your iPad or iPhone and installs it over the cable.
#   install-ipad.sh          the first connected iPad
#   install-ipad.sh iphone   the first connected iPhone
#   install-ipad.sh "Name"   the device with that name
# Needs (once): your Apple ID in Xcode ▸ Settings ▸ Accounts, and the device connected, trusted,
# with Developer Mode on (Settings ▸ Privacy & Security). With a free Apple ID the app
# runs for 7 days; run this again to renew it.
set -euo pipefail
export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BUILD="${KASTER_BUILD:-/Volumes/Extreme SSD/99. Kaster Build}"
TEAM=$(grep -m1 -oE "DEVELOPMENT_TEAM: [A-Z0-9]+" "$ROOT/KasterPad/project.yml" | awk "{print \$2}")
[ -n "$TEAM" ] || { echo "No team in KasterPad/project.yml: choose your Personal Team in Xcode (Signing & Capabilities) first."; exit 1; }
WANT="${1:-ipad}"
case "$WANT" in ipad) KIND="iPad"; MATCH="ipad" ;; iphone) KIND="iPhone"; MATCH="iphone" ;; *) KIND="$WANT"; MATCH="$WANT" ;; esac
IPAD=$(xcrun devicectl list devices 2>/dev/null | grep -iF "$MATCH" | grep -v simulated | grep -m1 -oE '[0-9A-F]{8}-[0-9A-F]{16}|[0-9A-F-]{36}' || true)
[ -n "$IPAD" ] || { echo "No $KIND found: connect it by cable, unlock it, tap Trust, and turn on Developer Mode."; exit 1; }
[ -d "$BUILD/KasterTypst.xcframework" ] || "$ROOT/KasterPad/build-typst.sh"
cd "$ROOT/KasterPad" && xcodegen generate >/dev/null
xcodebuild -project KasterPad.xcodeproj -scheme KasterPad -configuration Release \
  -destination "id=$IPAD" -derivedDataPath "$BUILD/xcode" \
  DEVELOPMENT_TEAM="$TEAM" -allowProvisioningUpdates -allowProvisioningDeviceRegistration build | grep -E "error:|BUILD" || true
APP="$BUILD/xcode/Build/Products/Release-iphoneos/Kaster.app"
xcrun devicectl device install app --device "$IPAD" "$APP"
echo "Installed Kaster on your $KIND. If it won't open, trust your Apple ID on it: Settings ▸ General ▸ VPN & Device Management."
