#!/usr/bin/env bash
# Create/publish a GitHub release from NorthD/Apple/dist with all artifacts + notes.
# Usage: scripts/publish-release.sh <tag> [notes-file]
set -euo pipefail
cd "$(dirname "$0")/.."
TAG="${1:-v1.0.0}"
NOTES="${2:-}"
DIST="NorthD/Apple/dist"
mapfile -t FILES < <(ls "$DIST"/*.dmg "$DIST"/*.zip "$DIST"/checksums.txt "$DIST"/icon.png 2>/dev/null)
if [ -z "${NOTES:-}" ]; then
  NOTES="$(mktemp)"
  cat > "$NOTES" <<'EOF'
NorthD 1.0 — macOS, iOS, and visionOS builds.

Download the build for your platform from the Release assets, or use the
download buttons on the website (which read downloads.json).

Platforms:
- macOS 14+: universal / Apple Silicon (arm64) / Intel (x86_64) .dmg
- iOS / iPadOS: device .zip (sideload via Xcode) and Simulator .zip
- visionOS 2+: Simulator .zip
- Source: NorthD-1.0.xcodeproj.zip

Notes:
- Ad-hoc signed; not notarized. If macOS blocks it, allow NorthD in
  System Settings > Privacy & Security, or right-click > Open.
- Verify SHA-256: shasum -a 256 <file>  (compare with checksums.txt / downloads.json)

Windows: there is no native Windows build (NorthD is Apple-platform); use the
web app or request an Electron/Tauri wrapper.
EOF
fi
gh release create "$TAG" "${FILES[@]}" --title "NorthD ${TAG#v}" --notes-file "$NOTES" --repo oobi865/northd
echo "published $TAG with ${#FILES[@]} asset(s)"
