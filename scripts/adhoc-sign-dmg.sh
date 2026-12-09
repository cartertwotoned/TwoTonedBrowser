#!/usr/bin/env bash
# Ad-hoc signs TwoToned.app inside a Mac disk image, in place.
#
# The build leaves the app with an incomplete signature. A downloaded app with
# a broken signature is reported by macOS as "damaged" and can't be opened at
# all. An ad-hoc signature carries no name or developer identity (the app stays
# unsigned in that sense); with it, macOS shows the usual "Apple could not
# verify" prompt, which the user can allow in System Settings › Privacy & Security.
#
#   scripts/adhoc-sign-dmg.sh path/to/TwoToned.dmg
set -euo pipefail
dmg="$1"
work="$(mktemp -d "${TMPDIR:-/tmp}/twotoned-sign.XXXXXX")"
trap 'hdiutil detach -quiet "$work/mnt" 2>/dev/null || true; rm -rf "$work"' EXIT

format="$(hdiutil imageinfo "$dmg" 2>/dev/null | awk -F': ' '/^Format:/ {print $2; exit}')"
volname="TwoToned"  # the Finder layout (dsstore) refers to this volume name

mkdir "$work/mnt" "$work/stage"
hdiutil attach -quiet -nobrowse -noautoopen -readonly -mountpoint "$work/mnt" "$dmg"
# Copies everything, including the hidden .background folder, .DS_Store and the Applications link.
ditto "$work/mnt" "$work/stage"
hdiutil detach -quiet "$work/mnt"

app="$work/stage/TwoToned.app"
xattr -cr "$app"
codesign --force --deep --sign - "$app"
codesign --verify --deep --strict "$app"

hdiutil create -quiet -volname "$volname" -srcfolder "$work/stage" -fs HFS+ \
  -format UDRW -o "$work/rw.dmg"
# Mark the volume as having a custom icon (.VolumeIcon.icns); the copy loses it.
hdiutil attach -quiet -nobrowse -noautoopen -mountpoint "$work/mnt" "$work/rw.dmg"
xattr -wx com.apple.FinderInfo \
  "0000000000000000040000000000000000000000000000000000000000000000" "$work/mnt"
hdiutil detach -quiet "$work/mnt"
hdiutil convert -quiet "$work/rw.dmg" -format "${format:-UDBZ}" -o "$work/out.dmg"
mv -f "$work/out.dmg" "$dmg"
echo "Ad-hoc signed TwoToned.app in $(basename "$dmg") (format ${format:-UDBZ})"
