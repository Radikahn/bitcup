#!/usr/bin/env bash
# Builds the iOS simulator dev client once so every checkout can reuse it.
# Only needs re-running when native dependencies or app.json change.
# Ad-hoc signed: without a signature the app has no keychain access.
# Output: build/dev-client/BitCup.app
set -euo pipefail
cd "$(dirname "$0")/.."
export LANG=en_US.UTF-8

bunx expo prebuild -p ios --no-install
(cd ios && pod install)
xcodebuild -workspace ios/BitCup.xcworkspace -scheme BitCup \
  -configuration Debug -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath build/derived ARCHS=arm64 ONLY_ACTIVE_ARCH=YES \
  CODE_SIGN_IDENTITY=- -quiet build
rm -rf build/dev-client && mkdir -p build/dev-client
cp -R build/derived/Build/Products/Debug-iphonesimulator/BitCup.app build/dev-client/
echo "built build/dev-client/BitCup.app"
