#!/bin/bash
set -euo pipefail

root=$(cd "$(dirname "$0")/../.." && pwd)
output=${1:?Supply an output directory}
mkdir -p "$output"
output=$(cd "$output" && pwd)
typst=${NOTEBAUER_TYPST:-$(command -v typst)}
if [[ $("$typst" --version | awk '{print $2}') != 0.15.1 ]]; then
    printf '%s\n' 'Install Typst 0.15.1 to match the bundled packages and license notices.' >&2
    exit 1
fi

architecture=$(uname -m)
app="$output/Notebauer Universal.app"
contents="$app/Contents"
typst_resources="$contents/Resources/typst"
bundle_id=com.notebauer.manuscriptlibraryreview
export TAURI_CONFIG="{\"identifier\":\"$bundle_id\"}"
export CARGO_TARGET_DIR=${CARGO_TARGET_DIR:-"$root/tauri/src-tauri/target"}

npm --prefix "$root/tauri" run build
cargo build --locked --manifest-path "$root/tauri/src-tauri/Cargo.toml" --features tauri/custom-protocol

mkdir -p "$contents/MacOS" "$typst_resources"
cp "$CARGO_TARGET_DIR/debug/notebauer" "$contents/MacOS/notebauer"
cp "$root/tauri/src-tauri/icons/icon.icns" "$contents/Resources/AppIcon.icns"
cp -RL "$root/Resources/Typst/packages" "$typst_resources/"
cp "$root/Resources/Typst/NOTICE.md" "$root/Downloads/Notebauer-CeTZ-source.tar.gz" "$typst_resources/"
cp -L "$typst" "$typst_resources/typst"
chmod 755 "$typst_resources/typst"
python3 "$root/scripts/license-notices.py" bundle "$contents/Resources"
python3 - "$root/tauri/src-tauri" "$contents/Info.plist" "$bundle_id" <<'PY'
import json
import plistlib
import sys
from pathlib import Path

source, destination, identifier = sys.argv[1:]
source = Path(source)
config = json.loads((source / "tauri.conf.json").read_text())
with (source / "Info.plist").open("rb") as file:
    info = plistlib.load(file)
info.update(
    CFBundleDisplayName="Notebauer Universal",
    CFBundleExecutable="notebauer",
    CFBundleIconFile="AppIcon",
    CFBundleIdentifier=identifier,
    CFBundleName="Notebauer Universal",
    CFBundlePackageType="APPL",
    CFBundleShortVersionString=config["version"],
    CFBundleVersion=config["version"],
    LSMinimumSystemVersion="13.0",
    NSHighResolutionCapable=True,
)
with open(destination, "wb") as file:
    plistlib.dump(info, file)
PY

codesign --force --deep --sign - "$app"
codesign --verify --deep --strict "$app"
archive="Notebauer-Universal-macOS-$architecture.zip"
cd "$output"
ditto -c -k --keepParent "$(basename "$app")" "$archive"
shasum -a 256 "$archive" > SHA256SUMS.txt
