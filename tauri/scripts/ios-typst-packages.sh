#!/bin/bash
set -euo pipefail
tauri_root=$(cd "$(dirname "$0")/.." && pwd)
packages=${NOTEBAUER_TYPST_PACKAGES:-}
for candidate in "$tauri_root/../Resources/Typst/packages" "/Applications/Notebauer.app/Contents/Resources/typst/packages"; do
    if [[ -z "$packages" && -d "$candidate" ]]; then packages=$candidate; fi
done
[[ -d "$packages" ]] || { echo "No Typst packages found. Set NOTEBAUER_TYPST_PACKAGES." >&2; exit 1; }
destination="$tauri_root/src-tauri/resources/typst/packages"
mkdir -p "$destination"
packages=$(cd "$packages" && pwd -P)
destination=$(cd "$destination" && pwd -P)
if [[ "$packages" != "$destination" ]]; then
    rsync -aL --delete "$packages/" "$destination/"
fi
printf 'Prepared iOS Typst packages in %s\n' "$destination"
