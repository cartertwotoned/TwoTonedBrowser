#!/usr/bin/env bash
# Publishes a TwoToned release from the maintainer's Mac:
#   1. checks the repo is clean and pushed, the version isn't released yet,
#      and CHANGELOG.md has a section for it (used as the release notes)
#   2. builds the Mac version here (skip with --skip-build)
#   3. downloads the Windows installer GitHub built for this same commit
#      (the Release workflow; skip with --mac-only)
#   4. checks the Mac app has no paths or names from this computer in it
#   5. signs the update feed with your key and shows what will be published
#   6. publishes the GitHub release only after you type "yes", then downloads
#      the files back and checks they match
#
#   scripts/release.sh [--skip-build] [--mac-only] [--key KEYFILE]
#
# The signing key defaults to keys/twotoned-update-signing.key next to the
# work folder. It is only read here, never copied or uploaded.
source "$(dirname "$0")/common.sh"

skip_build=0
mac_only=0
key="$TT_WORK/../keys/twotoned-update-signing.key"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --skip-build) skip_build=1 ;;
    --mac-only) mac_only=1 ;;
    --key) key="$2"; shift ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
  shift
done

fail() { echo "Stopped: $*" >&2; exit 1; }

[[ "$(uname -s)" == Darwin ]] || fail "run this on the Mac that builds the Mac version"
[[ -f "$key" ]] || fail "no signing key at $key (pass --key)"
command -v gh >/dev/null || fail "the GitHub CLI (gh) is needed"
version="$(tr -d '[:space:]' < "$TT_REPO/VERSION")"
tag="v$version"
cd "$TT_REPO"

# 1. Clean, pushed, and not released yet.
[[ -z "$(git status --porcelain)" ]] || fail "the repo has uncommitted changes"
git fetch -q origin
commit="$(git rev-parse HEAD)"
[[ "$commit" == "$(git rev-parse origin/main)" ]] || fail "push main first (this commit isn't on GitHub, or GitHub has newer commits)"
if gh release view "$tag" >/dev/null 2>&1; then
  fail "$tag is already released; raise VERSION first"
fi
bash "$TT_REPO/scripts/release-notes.sh" "$version" >/dev/null || fail "add the changes for $version to CHANGELOG.md"

# 2. Build the Mac version.
if [[ "$skip_build" == 0 ]]; then
  bash "$TT_REPO/scripts/prepare.sh"
  bash "$TT_REPO/scripts/build.sh"
fi
dmg="$TT_OBJDIR/dist/twotoned-$FIREFOX_VERSION.en-US.mac.dmg"
[[ -f "$dmg" ]] || fail "no Mac build at $dmg"
if [[ "$skip_build" == 1 ]]; then
  echo "Using the existing Mac build from $(date -r "$dmg" '+%Y-%m-%d %H:%M'). Make sure it was built from this commit."
fi

out="$TT_WORK/release-$version"
rm -rf "${out:?}"
mkdir -p "$out"
cp "$dmg" "$out/TwoToned-$version-macos-arm64.dmg"

# 3. The Windows installer from GitHub, built from this same commit.
if [[ "$mac_only" == 0 ]]; then
  run="$(gh run list --workflow release.yml --commit "$commit" --status success --limit 1 --json databaseId --jq '.[0].databaseId // empty')"
  [[ -n "$run" ]] || fail "GitHub has no successful Windows build of this commit yet (Actions › Release), or use --mac-only"
  gh run download "$run" --name windows-x64 --dir "$out/windows"
  exe="$(find "$out/windows" -name '*-windows-x64-setup.exe' | head -1)"
  [[ -n "$exe" ]] || fail "the Windows build had no installer"
  mv "$exe" "$out/TwoToned-$version-windows-x64-setup.exe"
  rm -rf "${out:?}/windows"
fi

# 4. Nothing from this computer in the Mac app: your username, home folder,
# computer name or host name. (The Windows installer is built on GitHub.)
ids="$(mktemp)"
mnt="$(mktemp -d)"
trap 'hdiutil detach -quiet "$mnt" 2>/dev/null || true; rm -rf "$mnt" "$ids"' EXIT
{
  id -un
  echo "$HOME"
  scutil --get ComputerName 2>/dev/null || true
  scutil --get LocalHostName 2>/dev/null || true
  hostname -s
} | awk 'length($0) >= 4' | sort -u > "$ids"
hdiutil attach -quiet -nobrowse -noautoopen -readonly -mountpoint "$mnt" "$out/TwoToned-$version-macos-arm64.dmg"
if hits="$(grep -rlaiF -f "$ids" "$mnt" 2>/dev/null)"; then
  echo "$hits" | sed "s|$mnt/||" >&2
  fail "the files above contain your username, home folder or computer name. Don't publish this build."
fi
hdiutil detach -quiet "$mnt"
echo "Checked: no username, home folder or computer name in the Mac app."

# 5. Sign the update feed (in a private Python environment with cryptography).
venv="$TT_WORK/release-venv"
if [[ ! -x "$venv/bin/python" ]]; then
  python3 -m venv "$venv"
  "$venv/bin/pip" install -q cryptography
fi
assets=(--asset "macos-arm64=$out/TwoToned-$version-macos-arm64.dmg")
[[ -f "$out/TwoToned-$version-windows-x64-setup.exe" ]] && assets+=(--asset "windows-x64=$out/TwoToned-$version-windows-x64-setup.exe")
TWOTONED_UPDATE_KEY="" "$venv/bin/python" "$TT_REPO/scripts/sign-update.py" --key "$key" --out "$out" "${assets[@]}"
# Each download needs its minisign signature (README › Check your download).
for f in "$out"/*.dmg "$out"/*.exe; do
  [[ -f "$f" ]] || continue
  [[ -s "$f.minisig" ]] || fail "no signature for $(basename "$f")"
done

# Release notes: this version's section of CHANGELOG.md.
if [[ -f "$out/TwoToned-$version-windows-x64-setup.exe" ]]; then
  notes="$(bash "$TT_REPO/scripts/release-notes.sh" "$version" --windows)"
else
  notes="$(bash "$TT_REPO/scripts/release-notes.sh" "$version")"
fi

# SHA-256 of each download in the notes, for people checking a file by hand
# (README › Check your download).
notes+=$'\n\n**SHA-256**\n\n```\n'"$(cd "$out" && shasum -a 256 -- *.dmg *.exe 2>/dev/null)"$'\n```'

# 6. Publish after you confirm, then check what's online matches.
echo
echo "Ready to publish $tag (commit ${commit:0:7}) to the public repo, with:"
(cd "$out" && shasum -a 256 -- *)
echo
read -r -p "Type yes to publish: " answer
[[ "$answer" == yes ]] || fail "not published"
gh release create "$tag" "$out"/* --target "$commit" --title "TwoToned $version" --notes "$notes"

check="$(mktemp -d)"
gh release download "$tag" --dir "$check"
for f in "$out"/*; do
  name="$(basename "$f")"
  [[ "$(sha256 "$f")" == "$(sha256 "$check/$name")" ]] || fail "$name online doesn't match the file here"
done
rm -rf "${check:?}"
echo "Published $tag, and the files online match the ones checked here."
