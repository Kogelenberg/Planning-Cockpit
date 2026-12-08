#!/bin/bash
# Bouwt de Mac-app-binary (voor Apple Silicon én Intel) en het icoon. Dit is
# alleen nodig na een wijziging in app/main.swift of app/make-icon.swift; het
# resultaat (app/bin/PlanningCockpit en app/icon.icns) staat in git, zodat
# ./maak-app.sh op een andere Mac niets hoeft te compileren.
set -e
cd "$(dirname "$0")"

mkdir -p bin
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "Compileren (arm64)..."
swiftc -O -swift-version 5 -target arm64-apple-macos12.0 main.swift -o "$TMP/arm64"
echo "Compileren (x86_64)..."
swiftc -O -swift-version 5 -target x86_64-apple-macos12.0 main.swift -o "$TMP/x86_64"
lipo -create "$TMP/arm64" "$TMP/x86_64" -output bin/PlanningCockpit
echo "Binary: $(lipo -archs bin/PlanningCockpit)"

echo "Icoon maken..."
swift make-icon.swift "$TMP/icon.iconset"
iconutil -c icns "$TMP/icon.iconset" -o icon.icns
echo "Klaar."
