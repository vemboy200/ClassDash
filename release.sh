#!/bin/bash
#
# Builds the Mac release on this Mac: ClassDash.app signed with the
# Developer ID and notarized, in a .dmg that's signed and notarized too,
# then attaches it to the GitHub release for the tag.
#
#     git tag v3.0.0 && git push fork v3.0.0     # starts the Windows build
#     ./release.sh v3.0.0
#
# ./release.sh v3.0.0 --no-upload stops after step 3, with the .dmg in
# release-builds/, to try it before anything goes to GitHub.
#
# ── Why here and not on GitHub ──
#
# Notarizing needs the Developer ID certificate's private key and the
# notary login. Both stay in this Mac's keychain (the login as the profile
# classdash-notary, see build.sh) rather than being copied into GitHub
# secrets. So GitHub's release workflow builds only the Windows installer,
# and this script does the Mac part.
#
# ── What it does ──
#
# 1. Exports the tag with `git archive` into a temporary folder, so the
#    build is exactly what's committed: no uncommitted edits and no
#    personal files (settings.json, logins, logs) can end up in the
#    bundled project template, whatever state this checkout is in.
# 2. `npm ci` there, the test suite (stops if it fails), then
#    `RELEASE=1 NOTARIZE=1 ./build.sh`: no project
#    path baked in, nothing installed into /Applications, and the app
#    notarized and stapled.
# 3. Puts the app in a .dmg next to an Applications shortcut, signs the
#    .dmg, notarizes it and staples it, so it opens without a warning even
#    offline. Both rounds with Apple take a few minutes each.
# 4. Checks both with Gatekeeper (spctl), keeps the .dmg in release-builds/
#    and uploads it to the release as ClassDash-<tag>.dmg (the name the
#    apps' update check looks for: any asset ending in .dmg).
#
# The release is a draft until you publish it on GitHub, whichever of this
# script and the Windows build gets there first. Drafts don't show up in
# the apps' update check, so nobody is offered a release that's missing
# one of its two downloads.
#
# Needs: the Developer ID Application certificate, the classdash-notary
# profile, Xcode's command line tools, Node, and gh signed in with access
# to the repository. Runs the test suite first and stops if it fails.

set -euo pipefail
PROJ="$(cd "$(dirname "$0")" && pwd)"
cd "$PROJ"

# Where releases live: the repository the apps' update check asks
# (16-summary.swift and electron/main.js). RELEASE_REPO overrides it.
REPO="${RELEASE_REPO:-vemboy200/ClassDash}"
NOTARY_PROFILE="classdash-notary"

TAG="${1:-}"
UPLOAD=1
[ "${2:-}" = "--no-upload" ] && UPLOAD=
if [ -z "$TAG" ]; then echo "Usage: ./release.sh v3.0.0 [--no-upload]" >&2; exit 1; fi
if ! git rev-parse -q --verify "refs/tags/$TAG" >/dev/null; then
  echo "No tag $TAG here. Tag the commit first: git tag $TAG && git push fork $TAG" >&2
  exit 1
fi
VERSION="${TAG#v}"

DEVID="$(security find-identity -v -p codesigning | grep -o '"Developer ID Application: [^"]*"' | head -1 | tr -d '"' || true)"
if [ -z "$DEVID" ]; then echo "No Developer ID Application certificate in the keychain." >&2; exit 1; fi
if [ -n "$UPLOAD" ]; then
  command -v gh >/dev/null || { echo "Needs gh (GitHub's command line tool)." >&2; exit 1; }
  gh auth status >/dev/null 2>&1 || { echo "gh isn't signed in: gh auth login" >&2; exit 1; }
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
OUT="$PROJ/release-builds"
DMG="$OUT/ClassDash-$TAG.dmg"
mkdir -p "$OUT"

echo "Release $TAG (version $VERSION), commit $(git rev-parse --short "$TAG^{commit}")"
echo

# ── 1–2. Build from the tag ──
echo "→ exporting $TAG"
git archive --format=tar "$TAG" | tar -x -C "$WORK" -f -
cd "$WORK"
echo "→ npm ci"
npm ci --no-audit --no-fund --loglevel=error
echo

# The whole test suite on this Mac, on the tag's own files, before anything
# is built. CI's Linux runs cover every push; this is where the Mac-only
# tests (the Swift ones) run for a release, since GitHub's macOS runners
# only run when started by hand. The file secrets store keeps the tests
# away from this Mac's real keychain.
echo "→ tests"
npm ci --prefix test --no-audit --no-fund --loglevel=error
if ! CLASSDASH_SECRETS_STORE=file npm test; then
  echo "Tests failed; not building the release." >&2
  exit 1
fi
echo
RELEASE=1 NOTARIZE=1 VERSION="$VERSION" ./build.sh

# A last look that the release build really has no project path in it.
if /usr/libexec/PlistBuddy -c "Print :ProjectPath" ClassDash.app/Contents/Info.plist >/dev/null 2>&1; then
  echo "The release build still has a ProjectPath in Info.plist; stopping." >&2
  exit 1
fi

# ── 3. The .dmg ──
echo
echo "→ ClassDash-$TAG.dmg"
mkdir dmg-staging
ditto ClassDash.app dmg-staging/ClassDash.app
ln -s /Applications dmg-staging/Applications
rm -f "$DMG"
hdiutil create -quiet -volname "ClassDash" -srcfolder dmg-staging -ov -format UDZO "$DMG"
codesign --force --timestamp -s "$DEVID" "$DMG"
echo "  notarizing the .dmg (uploading to Apple, takes a few minutes)…"
NOTARY_OUT="$(xcrun notarytool submit "$DMG" --keychain-profile "$NOTARY_PROFILE" --wait 2>&1 || true)"
if ! grep -q "status: Accepted" <<<"$NOTARY_OUT"; then
  echo "$NOTARY_OUT" >&2
  echo "  Apple didn't accept it. Why: xcrun notarytool log <id above> --keychain-profile $NOTARY_PROFILE" >&2
  exit 1
fi
xcrun stapler staple -q "$DMG"
echo "  notarized and stapled"

# ── 4. Check, then upload ──
echo
echo "→ Gatekeeper"
# Both must say accepted, source=Notarized Developer ID.
gatekeeper() {
  local result
  if ! result="$(spctl -a -vv "$@" 2>&1)" || ! grep -q "Notarized Developer ID" <<<"$result"; then
    echo "$result" >&2
    echo "Gatekeeper didn't accept it; stopping before the upload." >&2
    exit 1
  fi
  sed 's/^/  /' <<<"$result"
}
gatekeeper -t exec ClassDash.app
gatekeeper -t open --context context:primary-signature "$DMG"
cd "$PROJ"

if [ -z "$UPLOAD" ]; then
  echo
  echo "Done, not uploaded (--no-upload): $DMG"
  exit 0
fi

echo
echo "→ uploading to $REPO"
if ! gh release view "$TAG" -R "$REPO" >/dev/null 2>&1; then
  # A tag with a hyphen (v3.1.0-beta.1) is a pre-release, offered only to
  # people who turned on betas.
  PRE=()
  [[ "$TAG" == *-* ]] && PRE=(--prerelease)
  # The workflow may have made it in the meantime; then just upload.
  gh release create "$TAG" -R "$REPO" --verify-tag --draft ${PRE[@]+"${PRE[@]}"} \
    --title "ClassDash $TAG" --generate-notes >/dev/null 2>&1 ||
    gh release view "$TAG" -R "$REPO" >/dev/null
fi
gh release upload "$TAG" "$DMG" -R "$REPO" --clobber

echo
echo "Done. The .dmg is also kept at $DMG"
echo "The release stays a draft until you publish it:"
gh release view "$TAG" -R "$REPO" --json url,isDraft,assets \
  --jq '"  \(.url)\n  draft: \(.isDraft)\n  files: \([.assets[].name] | join(", "))"'
