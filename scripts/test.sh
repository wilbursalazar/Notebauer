#!/bin/bash
# Notebauer's tests. The code is compiled once into two testable libraries:
#   NotebauerCore  Sources/Core only. This also proves the core never needs screen code.
#   NotebauerApp   Sources/Core + Sources/App (everything except Sources/Main.swift), for tests
#               that drive real views, editors and windows.
# Each Tests/<Name>/ folder is compiled against one of them (named on its first line,
# `@testable import NotebauerCore` or `@testable import NotebauerApp`) and run.
#
#   scripts/test.sh                 every test
#   scripts/test.sh Vault Zotero    only those
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/notebauer-tests.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
FLAGS=(-target "$(uname -m)-apple-macos13.0" -module-cache-path "$WORK/cache")

library() {   # library <name> <optimize?> <sources...>: compile once per run, on first use
    local name=$1 optimize=$2; shift 2
    [ -f "$WORK/lib/$name/lib$name.a" ] && return 0
    [ -f "$WORK/lib/$name/failed" ] && return 1
    mkdir -p "$WORK/lib/$name"
    local module=${name%Fast}
    local extra=(); [ "$optimize" = yes ] && extra=(-O)
    echo "▸ building $name"
    swiftc "${FLAGS[@]}" ${extra[@]+"${extra[@]}"} -parse-as-library -enable-testing -module-name "$module" \
        -emit-module -emit-module-path "$WORK/lib/$name/$module.swiftmodule" \
        -emit-library -static -o "$WORK/lib/$name/lib$name.a" "$@" || { touch "$WORK/lib/$name/failed"; return 1; }
}
core() { library NotebauerCore no "$ROOT"/Sources/Core/*.swift; }
app() { library NotebauerApp no "$ROOT"/Sources/Core/*.swift "$ROOT"/Sources/App/*.swift; }

failed=()
run() {   # run <name> [sources...]: defaults to every .swift file in Tests/<name>
    local name=$1; shift
    local sources=(); [ $# -gt 0 ] && sources=("$@"); [ ${#sources[@]} -eq 0 ] && sources=("$ROOT/Tests/$name"/*.swift)
    local lib; lib=$(grep -ho -m1 '@testable import Notebauer[A-Za-z]*' "${sources[@]}" | head -1 | awk '{print $3}')
    local dir=NotebauerCore
    case "$name:$lib" in
        Performance:NotebauerCore) library NotebauerCoreFast yes "$ROOT"/Sources/Core/*.swift || { failed+=("$name"); return; }; dir=NotebauerCoreFast ;;
        *:NotebauerApp) app || { failed+=("$name"); return; }; dir=NotebauerApp ;;
        *) core || { failed+=("$name"); return; } ;;
    esac
    local parse=(); grep -q '@main' "${sources[@]}" && parse=(-parse-as-library)
    local optimize=(); [ "$name" = Performance ] && optimize=(-O)
    echo "▸ $name"
    if swiftc "${FLAGS[@]}" ${optimize[@]+"${optimize[@]}"} ${parse[@]+"${parse[@]}"} -I "$WORK/lib/$dir" -L "$WORK/lib/$dir" -l"$dir" \
        "${sources[@]}" -o "$WORK/$name" && (cd "$ROOT" && "$WORK/$name"); then :; else failed+=("$name"); fi
}

wanted() { [ $# -eq 0 ] && return 0; local n; for n in "${SELECTED[@]}"; do [ "$n" = "$1" ] && return 0; done; return 1; }
SELECTED=(); [ $# -gt 0 ] && SELECTED=("$@")
want() { [ ${#SELECTED[@]} -eq 0 ] || wanted "$1" "${SELECTED[@]}"; }

for dir in "$ROOT"/Tests/*/; do
    name=$(basename "$dir")
    want "$name" && run "$name"
done

if [ ${#failed[@]} -gt 0 ]; then echo; echo "✗ Failed: ${failed[*]}"; exit 1; fi
echo; echo "✓ All tests passed"
