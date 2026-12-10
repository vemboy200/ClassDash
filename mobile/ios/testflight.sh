#!/bin/bash
#
# Archives the iPhone/iPad app and uploads it to App Store Connect, where it
# shows up in TestFlight after Apple processes it (about 5–15 minutes).
#
#     mobile/ios/testflight.sh             # archive and upload
#     mobile/ios/testflight.sh --no-upload # archive and export only, to check
#
# Signing is automatic, with the team in Signing.xcconfig (git-ignored; copy
# Signing.example.xcconfig). It signs in to App Store Connect with the API key
# in upload-key.env (git-ignored; copy upload-key.example.env) when that file
# exists, and otherwise with the Apple account Xcode is signed in with, which
# needs the Admin or App Manager role and has to be signed in again now and
# then. The key doesn't expire until it's revoked. The app must already exist in
# App Store Connect with the bundle id com.clottie.classdash.
#
# The version is MARKETING_VERSION in the project (the desktop release it
# goes with). The build number is the commit count, so each upload gets a
# higher one, which App Store Connect requires; commit before uploading
# again. Only committed changes count towards it, so a dirty tree stops here.

set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
cd "$HERE"

UPLOAD=1
[ "${1:-}" = "--no-upload" ] && UPLOAD=

# App Review refuses builds made with a beta Xcode (TestFlight takes them),
# and nothing in a beta Xcode's own files says it's a beta. So this builds
# with /Applications/Xcode.app, where the App Store puts the released one,
# whatever xcode-select points at. DEVELOPER_DIR picks another on purpose.
if [ -z "${DEVELOPER_DIR:-}" ] && [ -d /Applications/Xcode.app ]; then
  export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
fi
echo "→ building with $(xcodebuild -version | tr '\n' ' ')from ${DEVELOPER_DIR:-$(xcode-select -p)}"

TEAM="$(sed -n 's/^DEVELOPMENT_TEAM *= *//p' Signing.xcconfig 2>/dev/null | tr -d ' ')"
if [ -z "$TEAM" ]; then echo "No DEVELOPMENT_TEAM in mobile/ios/Signing.xcconfig (copy Signing.example.xcconfig)." >&2; exit 1; fi
if [ -n "$UPLOAD" ] && [ -n "$(git status --porcelain -- .)" ]; then
  echo "Uncommitted changes in the app; commit first, so the build number matches what's in it." >&2
  exit 1
fi
BUILD="$(git rev-list --count HEAD)"

# The API key, if there is one: nothing about it is printed.
AUTH=()
if [ -f upload-key.env ]; then
  # shellcheck disable=SC1091
  . ./upload-key.env
  if [ -z "${ASC_KEY_PATH:-}" ] || [ -z "${ASC_KEY_ID:-}" ] || [ -z "${ASC_ISSUER_ID:-}" ]; then
    echo "upload-key.env needs ASC_KEY_PATH, ASC_KEY_ID and ASC_ISSUER_ID." >&2; exit 1
  fi
  if [ ! -f "$ASC_KEY_PATH" ]; then echo "The key file in upload-key.env (ASC_KEY_PATH) isn't there." >&2; exit 1; fi
  AUTH=(-authenticationKeyPath "$ASC_KEY_PATH" -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID")
  echo "→ signing in to App Store Connect with the API key in upload-key.env"
else
  echo "→ signing in to App Store Connect with the account in Xcode (no upload-key.env)"
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
ARCHIVE="$WORK/ClassDash.xcarchive"

echo "→ archiving build $BUILD"
xcodebuild -quiet -project ClassDash.xcodeproj -scheme ClassDash -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$ARCHIVE" \
  -allowProvisioningUpdates ${AUTH[@]+"${AUTH[@]}"} CURRENT_PROJECT_VERSION="$BUILD" archive

cat > "$WORK/export.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>$([ -n "$UPLOAD" ] && echo upload || echo export)</string>
  <key>teamID</key><string>$TEAM</string>
  <key>signingStyle</key><string>automatic</string>
  <key>uploadSymbols</key><true/>
  <key>manageAppVersionAndBuildNumber</key><false/>
</dict>
</plist>
PLIST

echo "→ $([ -n "$UPLOAD" ] && echo "uploading to App Store Connect" || echo "exporting")"
xcodebuild -quiet -exportArchive -archivePath "$ARCHIVE" -exportOptionsPlist "$WORK/export.plist" \
  -exportPath "$WORK/export" -allowProvisioningUpdates ${AUTH[@]+"${AUTH[@]}"}

if [ -n "$UPLOAD" ]; then
  echo "Uploaded build $BUILD. It shows in App Store Connect → TestFlight once Apple has processed it."
else
  mkdir -p "$HERE/build"
  cp "$WORK/export/"*.ipa "$HERE/build/"
  echo "Exported, not uploaded: $HERE/build/$(cd "$WORK/export" && ls *.ipa)"
fi
