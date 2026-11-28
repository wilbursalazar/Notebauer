#!/bin/bash
# Builds Typst (Native/KasterTypst) for iPad and the iPad Simulator and packages it as an
# xcframework on the external drive, where NotebauerPad's project expects it.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BUILD="${NOTEBAUER_BUILD:-/Volumes/Extreme SSD/99. Kaster Build}"
export CARGO_HOME="$BUILD/cargo-home" IPHONEOS_DEPLOYMENT_TARGET=17.0
T="$BUILD/typst-target"
cd "$ROOT/Native/KasterTypst"
for target in aarch64-apple-ios aarch64-apple-ios-sim; do ~/.cargo/bin/cargo build --release --target "$target" --target-dir "$T"; done
rm -rf "$BUILD/KasterTypst.xcframework" "$BUILD/headers"
mkdir -p "$BUILD/headers" && cp include/kaster_typst.h include/module.modulemap "$BUILD/headers/"
xcodebuild -create-xcframework \
  -library "$T/aarch64-apple-ios/release/libkaster_typst.a" -headers "$BUILD/headers" \
  -library "$T/aarch64-apple-ios-sim/release/libkaster_typst.a" -headers "$BUILD/headers" \
  -output "$BUILD/KasterTypst.xcframework"
echo "Built $BUILD/KasterTypst.xcframework"
