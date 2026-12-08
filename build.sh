#!/bin/bash
#
# Builds both of the project's apps and bakes the project path into them.
#
# ── Why this script exists at all ──
#
# The apps need to know where the project lives, and they can't figure
# that out on their own: the "Summary" copy lives in /Applications, far
# from the folder. The path used to just be hardcoded into the source —
# and along with it, someone's home folder and username would have ended
# up in the repository.
#
# Now the path is computed HERE, from this script's own location, and
# baked in at build time. It never appears in the source.
#
# ── Running it ──
#     ./build.sh
#
# RELEASE=1 ./build.sh is the build release.sh makes for downloading: no
# project path baked in (it would be the builder's own folder, meaningless
# on anyone else's Mac; resolveProjectDir() in 16-summary.swift asks
# instead), and nothing installed into this Mac's /Applications.
#
# Needs rerunning after every edit to a .applescript or .swift file:
# editing the source alone changes nothing until the app is rebuilt.
# This has already caused confusion twice.
#
# Variables are named in LATIN on purpose: the shell doesn't accept
# Cyrillic names at all, and reads a line like `ИМЯ=значение` as an
# attempt to run a program by that name. Same as AppleScript. Caught the
# very first time this script ran.

set -e
PROJ="$(cd "$(dirname "$0")" && pwd)"
cd "$PROJ"
TMPDIR_="$(mktemp -d)"
trap 'rm -rf "$TMPDIR_"' EXIT

# ── Version ───────────────────────────────────────────────────────
#
# Baked into Info.plist below so the app can actually tell "check for
# updates" what it's running. Used to be a hardcoded "1.0" that never
# changed no matter what tag a release actually shipped under — silently
# disconnected from the real version the whole time, and nothing this
# project does with the app's version (this check included) worked
# right until that stopped being true.
#
# The release workflow passes VERSION explicitly (the tag, "v" stripped —
# see .github/workflows/release.yml). A local build has no tag to go by,
# so it falls back to `git describe`: the nearest tag plus a commit
# count/hash if HEAD isn't exactly on one, which is at least honest about
# "not a real release build" instead of quietly claiming to be v1.0.
# `--always` covers a repo with no tags at all yet, falling back to just
# the short hash; the final `|| echo` covers no git history at all
# (a zip download, not a clone).
#
# Between releases, a local build is named after the version it's heading
# to, NEXT_VERSION: "3.0.0-dev.57+e27cf92" (57 commits since the last tag,
# then the commit, ".dirty" with uncommitted changes), not "2.8.0-57-g…",
# which read as an old version. The "-dev" part makes it older than the
# real 3.0.0 to the update check (isNewer in 26-update-check.js and both
# apps), so that release is still offered to it. Bump NEXT_VERSION after
# each release.
NEXT_VERSION="3.1.0"
if [ -z "$VERSION" ]; then
  DESCRIBED="$(git describe --tags --long --always --dirty 2>/dev/null || true)"
  if [[ "$DESCRIBED" =~ ^v?([0-9.]+)-([0-9]+)-g([0-9a-f]+)(-dirty)?$ ]]; then
    if [ "${BASH_REMATCH[2]}" = "0" ] && [ -z "${BASH_REMATCH[4]}" ]; then
      VERSION="${BASH_REMATCH[1]}"          # exactly on a release tag
    else
      VERSION="$NEXT_VERSION-dev.${BASH_REMATCH[2]}+${BASH_REMATCH[3]}${BASH_REMATCH[4]:+.dirty}"
    fi
  else
    VERSION="$NEXT_VERSION-dev${DESCRIBED:++$DESCRIBED}"
  fi
fi
VERSION="${VERSION#v}"

echo "Project: $PROJ"
echo "Version: $VERSION"
echo

# ── Code-signing identity ────────────────────────────────────────
#
# Ad-hoc signing (-s -) gives the app a NEW identity every single
# rebuild, since the signature is derived from the binary's own content.
# macOS ties Automation/Files-and-Folders permission grants to that
# identity — so every rebuild looked like a brand new, never-approved
# app, and a permission granted before this rebuild stopped applying
# after it. Confirmed live: the notifier got blocked from launching the
# browser for "check now" right after a rebuild that had already been
# granted permission once.
#
# If a local code-signing certificate named below exists in the
# keychain, it's used instead — same identity every rebuild, so a grant
# survives. Falls back to ad-hoc if it doesn't exist yet, same as before.
# Creating that certificate is a one-time, manual step (Keychain Access
# → Certificate Assistant → Create a Certificate → Code Signing) — not
# something this script creates on its own, since it means asking macOS
# to trust a new identity, and that's a call for a person to make, not
# a build script.
#
# A Developer ID Application certificate, when there is one, comes first:
# it's the only kind Apple notarizes, and using it for local builds too
# keeps one identity everywhere, so permissions granted to a local build
# carry over to a release. --timestamp (Apple's signing-time server) is
# needed for notarization and only works with an Apple-issued certificate.
#
# Every kind is signed with the hardened runtime (--options runtime),
# which notarization requires. Tested 2026-11-29 on a copy of the app:
# the window, the page's bridge, starting Node and the Home API, and
# Apple Intelligence (--ai-respond) all work under it with no
# entitlements, since the app uses nothing the hardened runtime blocks
# (JIT, unsigned plug-ins, the camera or microphone). The bundled Node
# (Contents/Helpers/node, below) is the exception and gets its own.
LOCAL_CERT_NAME="SHREK School Software Local"
DEVID="$(security find-identity -v -p codesigning 2>/dev/null | grep -o '"Developer ID Application: [^"]*"' | head -1 | tr -d '"')"
SIGN_FLAGS=(--force --options runtime)
if [ -n "$DEVID" ]; then
  CODESIGN_ID="$DEVID"
  SIGN_FLAGS+=(--timestamp)
  echo "Signing with Developer ID (can be notarized)"
elif security find-identity -v -p codesigning 2>/dev/null | grep -q "$LOCAL_CERT_NAME"; then
  CODESIGN_ID="$LOCAL_CERT_NAME"
  echo "Signing with local certificate: $LOCAL_CERT_NAME"
else
  CODESIGN_ID="-"
  echo "No \"$LOCAL_CERT_NAME\" certificate found — signing ad-hoc."
  echo "Automation permissions will need re-granting after every rebuild"
  echo "until one exists. See the README for how to create it."
fi
echo

# ── ClassDash (the summary window AND the notifier) ──
#
# THIS USED TO BE TWO APPS. A second one, invisible (LSUIElement),
# handled the page's buttons via the napominalka:// URL scheme and
# showed the desktop notification popup, built from
# 07-notifier.applescript. Both of those jobs now live directly in
# 16-summary.swift instead:
#
#   - Buttons: the page's own dispatchAction() (08-page.js) hands
#     actions straight to this app through a WKScriptMessageHandler
#     bridge when it's open in this window. When the page is a plain
#     browser tab instead, this app still claims napominalka:// (see
#     CFBundleURLTypes below) and handles it the same way, via the
#     Apple Event handler registered in applicationWillFinishLaunching.
#   - Notifications: `ClassDash --notify` is a distinct,
#     window-less launch mode (see runNotifyMode() in 16-summary.swift)
#     that posts through UserNotifications and exits, instead of a
#     separate always-resident app doing it.
#
# One app, one thing to sign, one permission surface, one place a
# napominalka:// registration can point to instead of two apps
# potentially fighting over the same URL scheme claim.
#
# A real Swift program, WKWebView draws the window. The path gets baked
# into Info.plist under the key "ProjectPath", and that's where
# 16-summary.swift reads it from.
APP_NAME="ClassDash"
if command -v swiftc >/dev/null; then
  echo "→ $APP_NAME"
  mkdir -p "$APP_NAME.app/Contents/MacOS"
  mkdir -p "$APP_NAME.app/Contents/Resources"
  # AppIcon.icns is committed to the repo, not generated at build time —
  # keeps build.sh dependency-free (no image library needed just to
  # copy a file that changes maybe once a year). icon-source.png, the
  # original 32x32 pixel-art export, is kept alongside it for whenever
  # the icon actually needs regenerating — every size in the .icns was
  # produced from that with nearest-neighbor scaling, not smooth
  # resampling, specifically to keep the pixel art crisp instead of
  # blurring it at the larger sizes macOS actually needs (up to 1024x1024).
  cp assets/AppIcon.icns "$APP_NAME.app/Contents/Resources/AppIcon.icns"
  # The menu bar icon: the app icon as a template image (only its shape;
  # macOS paints it in the menu bar's own colour, light or dark). Made from
  # icon-source.png: cyan clear, the body, the speed lines and the screen's
  # lines solid, the white screen a hole. 32px, shown at 16pt (a whole 2:1).
  cp assets/menubar-icon.png "$APP_NAME.app/Contents/Resources/menubar-icon.png"
  # The boot screen: the Clottie logo (and its sound, if chosen) shown for a
  # moment as the window opens (bootThenShow() in 16-summary.swift).
  rm -rf "$APP_NAME.app/Contents/Resources/boot"
  cp -R assets/boot "$APP_NAME.app/Contents/Resources/boot"

  # ── Project template, bundled for the new-project setup wizard ──
  #
  # A pristine copy of the runtime source — no git history, no generated
  # data. setUpNewProject() in 16-summary.swift copies this into wherever
  # the user picks when they don't already have a project folder to point
  # at, so a first-time setup never needs git or npm by hand. Deliberately
  # NOT the whole repo: no .git, no .browser (Brave itself — the wizard's
  # own browser-install step downloads that fresh into wherever this
  # template lands, not here), no browser-profile (a login session is
  # inherently per-install, never something to ship), no docs (not needed
  # at runtime), and none of the gitignored generated files (summary.html,
  # settings.json, etc.) — a fresh setup is supposed to start with none of
  # those. node_modules IS included (small, ~18MB) so the wizard's first
  # --redraw pass, and everything after it, works without the user ever
  # running "npm install" themselves.
  TEMPLATE_DIR="$APP_NAME.app/Contents/Resources/ProjectTemplate"
  rm -rf "$TEMPLATE_DIR"
  mkdir -p "$TEMPLATE_DIR"
  cp ./src/*.js "$TEMPLATE_DIR/"
  cp package.json "$TEMPLATE_DIR/"
  cp src/settings.example.json "$TEMPLATE_DIR/"
  cp -R src/services src/icons "$TEMPLATE_DIR/"
  cp -R node_modules "$TEMPLATE_DIR/node_modules"
  # PDF.js (Settings → Calendar, 32-calendar-pdf.js) only needs its legacy
  # build's two minified files and the cmaps; the rest of the package is
  # other builds, source maps and viewer code, about 35MB. @napi-rs/canvas
  # is its optional page renderer, never used here (the reader takes text
  # and shapes, it never draws a page). electron/package.json leaves out the
  # same files.
  PDFJS="$TEMPLATE_DIR/node_modules/pdfjs-dist"
  rm -rf "$PDFJS/build" "$PDFJS/web" "$PDFJS/image_decoders" "$PDFJS/types" "$PDFJS/standard_fonts" \
         "$PDFJS/legacy/web" "$PDFJS/legacy/image_decoders" "$TEMPLATE_DIR/node_modules/@napi-rs"
  find "$PDFJS/legacy/build" -type f ! -name pdf.min.mjs ! -name pdf.worker.min.mjs -delete
  echo "  project template bundled ($(du -sh "$TEMPLATE_DIR" | cut -f1))"

  # ── Node, bundled (Contents/Helpers/node) ──
  #
  # Every check, the page and the Home API are Node scripts. The app used to
  # run whatever `node` the Mac had (Homebrew's or nodejs.org's), so a Mac
  # without one got an app that silently never checked anything, and
  # installing Node means Terminal or an installer most people have never
  # heard of. The Windows app never had this problem: Electron is Node.
  #
  # The official build from nodejs.org, pinned and checked against its
  # SHA-256 (from that release's SHASUMS256.txt), kept in a cache folder so
  # a rebuild doesn't download ~50MB again. Only the `node` binary goes in,
  # not npm: nothing in the app runs npm.
  #
  # Re-signed with this build's identity: Node's own signature asks for
  # get-task-allow (debugging), which notarization refuses. What stays is
  # what V8 needs under the hardened runtime: JIT and writable code memory,
  # and library validation off so a native add-on (Playwright's
  # fsevents.node, or one an npm install builds) still loads when it isn't
  # signed by the same team. 16-summary.swift prefers this copy and falls
  # back to a `node` on PATH (an older build, or someone deleting it).
  NODE_VERSION="v26.14.0"
  NODE_SHA256="57b68150e469154b550b3c7cc37311c53daeeb8517641d601e40c53e4c8ce26a"   # darwin-arm64.tar.xz
  NODE_DIST="node-$NODE_VERSION-darwin-arm64"
  if [ "$(uname -m)" != "arm64" ]; then
    echo "  bundled Node is arm64 only (Intel Macs aren't supported), skipping it" >&2
  else
    NODE_CACHE="$HOME/Library/Caches/ClassDash-build"
    mkdir -p "$NODE_CACHE"
    if [ ! -f "$NODE_CACHE/$NODE_DIST/bin/node" ]; then
      echo "  downloading Node $NODE_VERSION…"
      curl -sSfL -o "$TMPDIR_/$NODE_DIST.tar.xz" "https://nodejs.org/dist/$NODE_VERSION/$NODE_DIST.tar.xz"
      if [ "$(shasum -a 256 "$TMPDIR_/$NODE_DIST.tar.xz" | cut -d' ' -f1)" != "$NODE_SHA256" ]; then
        echo "  Node download doesn't match its SHA-256, stopping" >&2; exit 1
      fi
      tar -xf "$TMPDIR_/$NODE_DIST.tar.xz" -C "$NODE_CACHE"
    fi
    mkdir -p "$APP_NAME.app/Contents/Helpers"
    cp "$NODE_CACHE/$NODE_DIST/bin/node" "$APP_NAME.app/Contents/Helpers/node"
    cat > "$TMPDIR_/node.entitlements" <<'ENT'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>com.apple.security.cs.allow-jit</key><true/>
    <key>com.apple.security.cs.allow-unsigned-executable-memory</key><true/>
    <key>com.apple.security.cs.disable-library-validation</key><true/>
</dict>
</plist>
ENT
    codesign "${SIGN_FLAGS[@]}" --entitlements "$TMPDIR_/node.entitlements" -s "$CODESIGN_ID" "$APP_NAME.app/Contents/Helpers/node"
    echo "  Node $NODE_VERSION bundled"
  fi

  # A release build leaves the key out (see RELEASE at the top).
  PROJECT_PATH_KEY="    <key>ProjectPath</key><string>$PROJ</string>"
  [ -n "$RELEASE" ] && PROJECT_PATH_KEY="    <!-- No ProjectPath: a release build (RELEASE=1), see build.sh -->"

  cat > "$APP_NAME.app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleExecutable</key><string>$APP_NAME</string>
    <key>CFBundleIconFile</key><string>AppIcon</string>
    <key>CFBundleIdentifier</key><string>com.artem.svodka</string>
    <key>CFBundleName</key><string>$APP_NAME</string>
    <key>CFBundlePackageType</key><string>APPL</string>
    <key>CFBundleShortVersionString</key><string>$VERSION</string>
    <key>NSHighResolutionCapable</key><true/>
$PROJECT_PATH_KEY
    <!-- Claims napominalka:// -- the fallback path for when the page is
         opened as a plain browser tab instead of in this window (see
         handleGetURL in 16-summary.swift). The formerly-separate
         notifier app used to register this instead; only one app
         should claim it now. -->
    <key>CFBundleURLTypes</key>
    <array>
      <dict>
        <key>CFBundleURLName</key><string>napominalka</string>
        <key>CFBundleURLSchemes</key>
        <array><string>napominalka</string></array>
      </dict>
    </array>
</dict>
</plist>
PLIST
  # -target pins the deployment target explicitly: some Swift toolchains
  # default the binary's minimum-OS requirement to whatever future macOS
  # the SDK itself targets (seen defaulting to "28.0" on a toolchain
  # running under macOS 27), which makes Launch Services flat-out refuse
  # to open the app on anything older than that — a launch failure with
  # no useful error, only visible via `otool -l` on the built binary.
  # MACOSX_DEPLOYMENT_TARGET alone did not override this; -target does.
  # 11.0 covers everything this app actually uses (NSWindow, WKWebView).
  # $(uname -m) keeps this working on both Apple Silicon and Intel.
  # Apple Intelligence (--ai-respond, for 37-ai.js) comes from
  # FoundationModels, which only macOS 26+ has. Linked weakly, so the app
  # still opens on older macOS (where it just answers "needs macOS 26");
  # an SDK without it builds the app without that mode (#if canImport).
  WEAK_FM=()
  if [ -d "$(xcrun --show-sdk-path 2>/dev/null)/System/Library/Frameworks/FoundationModels.framework" ]; then
    WEAK_FM=(-Xlinker -weak_framework -Xlinker FoundationModels)
  fi
  swiftc -O -target "$(uname -m)-apple-macos11" "${WEAK_FM[@]}" -o "$APP_NAME.app/Contents/MacOS/$APP_NAME" mac/16-summary.swift
  # Inside out: native code in the bundled project template first (today
  # only Playwright's optional fsevents.node), since Apple checks every
  # piece of native code in the app, then the app itself, which seals
  # the rest. No 2>/dev/null: a failed signature should stop the build.
  find "$APP_NAME.app/Contents/Resources" -type f \( -name '*.node' -o -name '*.dylib' \) -print0 |
    while IFS= read -r -d '' native; do codesign "${SIGN_FLAGS[@]}" -s "$CODESIGN_ID" "$native"; done
  codesign "${SIGN_FLAGS[@]}" -s "$CODESIGN_ID" "$APP_NAME.app"
  if [ -n "$RELEASE" ]; then echo "  built (release: no project path)"; else echo "  built, path baked into Info.plist"; fi

  # ── Notarizing (NOTARIZE=1 ./build.sh) ──
  #
  # Off by default: it uploads the app to Apple and waits a few minutes,
  # which an everyday rebuild doesn't need. Needs the Developer ID above
  # and the notary login saved once with
  #   xcrun notarytool store-credentials classdash-notary --apple-id … --team-id …
  # which keeps the password in the keychain, never here. Stapling then
  # puts Apple's ticket inside the app, so Gatekeeper accepts it without
  # asking Apple again (offline, or on a school network that blocks it).
  # First accepted 2026-11-29, with no issues reported.
  if [ -n "$NOTARIZE" ]; then
    if [ -z "$DEVID" ]; then echo "  NOTARIZE needs a Developer ID Application certificate" >&2; exit 1; fi
    echo "  notarizing (uploading to Apple, takes a few minutes)…"
    ditto -c -k --keepParent "$APP_NAME.app" "$TMPDIR_/$APP_NAME.zip"
    NOTARY_OUT="$(xcrun notarytool submit "$TMPDIR_/$APP_NAME.zip" --keychain-profile classdash-notary --wait 2>&1)"
    # Judged by the status Apple reports, not notarytool's exit code.
    if ! grep -q "status: Accepted" <<<"$NOTARY_OUT"; then
      echo "$NOTARY_OUT" >&2
      echo "  Apple didn't accept it. Why: xcrun notarytool log <id above> --keychain-profile classdash-notary" >&2
      exit 1
    fi
    xcrun stapler staple -q "$APP_NAME.app"
    echo "  notarized and stapled"
  fi

  # A copy in /Applications: Quick Actions only list programs from there,
  # so that's the only way to bind a keyboard shortcut to the window —
  # and it's where a real installed app is expected to live anyway.
  # Always installed/updated here, not just when a copy already exists.
  # Not for a release build: that's for other people's Macs, and replacing
  # this one's working copy with a pathless one would only make it ask
  # where the project is.
  if [ -z "$RELEASE" ]; then
    rm -rf "/Applications/$APP_NAME.app"
    cp -R "$APP_NAME.app" /Applications/
    echo "  installed to /Applications/$APP_NAME.app"

    # macOS needs to be told this app claims napominalka:// -- that
    # doesn't happen on its own until something (Finder, Spotlight)
    # happens to notice it. lsregister forces it immediately, so a
    # napominalka:// link works right after this build finishes instead
    # of only after the app happens to get noticed some other way.
    /System/Library/Frameworks/CoreServices.framework/Versions/A/Frameworks/LaunchServices.framework/Versions/A/Support/lsregister \
      -f "/Applications/$APP_NAME.app" 2>/dev/null
  fi
else
  echo "→ swiftc not found, skipping $APP_NAME (needs developer tools)"
fi

# ── Check now ─────────────────────────────────────────────────
#
# This app was removed on August 14th: manual triggering moved to a long
# press on the "reload" button. The source is kept around, so it's only
# built if the app still exists.
if [ -d "Проверить сейчас.app" ] && [ -f 09-проверить-сейчас.applescript ]; then
  echo "→ Check now"
  # The placeholder is named ПУТЬ_ПРОЕКТА — exactly as it is in the source.
  #
  # There used to be a typo here, "ПУТЬ_PROJА": a bulk replace of "ПРОЕКТ"
  # with "PROJ" (shell variables have to be Latin) reached into the middle
  # of this word too. The result was a mix of Latin and Cyrillic letters,
  # indistinguishable by eye, and the substitution silently failed to
  # match. It never misfired only because this whole branch only runs
  # when the app already exists.
  sed "s|ПУТЬ_ПРОЕКТА|$PROJ|" 09-проверить-сейчас.applescript > "$TMPDIR_/check.applescript"
  osacompile -o "$TMPDIR_/Проверить сейчас.app" "$TMPDIR_/check.applescript"
  cp "$TMPDIR_/Проверить сейчас.app/Contents/Resources/Scripts/main.scpt" \
     "Проверить сейчас.app/Contents/Resources/Scripts/main.scpt"
  codesign --force --deep -s "$CODESIGN_ID" "Проверить сейчас.app" 2>/dev/null
  echo "  built"
fi

echo
echo "Done."
