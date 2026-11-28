#!/bin/bash
# Builds Notebauer for your iPad and installs it over the cable.
# Needs (once): your Apple ID in Xcode ▸ Settings ▸ Accounts, and the iPad connected, trusted,
# with Developer Mode on (iPad Settings ▸ Privacy & Security). With a free Apple ID the app
# runs for 7 days; run this again to renew it.
set -euo pipefail
export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BUILD="${NOTEBAUER_BUILD:-/Volumes/Extreme SSD/99. Kaster Build}"
TEAM=$(grep -m1 -oE "DEVELOPMENT_TEAM: [A-Z0-9]+" "$ROOT/NotebauerPad/project.yml" | awk "{print \$2}")
[ -n "$TEAM" ] || { echo "No team in NotebauerPad/project.yml: choose your Personal Team in Xcode (Signing & Capabilities) first."; exit 1; }
IPAD=$(xcrun devicectl list devices 2>/dev/null | grep -i ipad | grep -v simulated | grep -m1 -oE '[0-9A-F]{8}-[0-9A-F]{16}|[0-9A-F-]{36}' || true)
[ -n "$IPAD" ] || { echo "No iPad found: connect it by cable, tap Trust on the iPad, and turn on Developer Mode."; exit 1; }
[ -d "$BUILD/KasterTypst.xcframework" ] || "$ROOT/NotebauerPad/build-typst.sh"
cd "$ROOT/NotebauerPad" && xcodegen generate >/dev/null
xcodebuild -project NotebauerPad.xcodeproj -scheme NotebauerPad -configuration Release \
  -destination "id=$IPAD" -derivedDataPath "$BUILD/xcode" \
  DEVELOPMENT_TEAM="$TEAM" -allowProvisioningUpdates -allowProvisioningDeviceRegistration build | grep -E "error:|BUILD" || true
APP="$BUILD/xcode/Build/Products/Release-iphoneos/Notebauer.app"
xcrun devicectl device install app --device "$IPAD" "$APP"
echo "Installed Notebauer on your iPad. If it won't open, trust your Apple ID on the iPad: Settings ▸ General ▸ VPN & Device Management."
