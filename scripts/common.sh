# Shared paths for the build scripts. Source this file; don't run it.
set -euo pipefail
TT_REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# Work folder for source, build output and toolchains (kept outside the repo).
TT_WORK="${TT_WORK:-$(cd "$TT_REPO/.." && pwd)/build}"
FIREFOX_VERSION="$(tr -d '[:space:]' < "$TT_REPO/firefox-version.txt")"
TT_SRC="$TT_WORK/src/firefox-$FIREFOX_VERSION"
if [[ -z "${TT_TARGET:-}" ]]; then
  case "$(uname -s)" in
    Darwin) TT_TARGET=macos-arm64 ;;
    *) TT_TARGET=windows-x64 ;;
  esac
fi
TT_OBJDIR="${TT_OBJDIR:-$TT_WORK/obj-$TT_TARGET}"
export TT_REPO TT_WORK TT_SRC TT_TARGET TT_OBJDIR FIREFOX_VERSION
export MOZBUILD_STATE_PATH="${MOZBUILD_STATE_PATH:-$TT_WORK/mozbuild}"
# SHA-256 of a file (shasum on macOS, sha256sum in MozillaBuild on Windows).
sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d' ' -f1
  else
    shasum -a 256 "$1" | cut -d' ' -f1
  fi
}
if [[ "$TT_WORK" == *" "* ]]; then
  echo "The work folder path must not contain spaces: $TT_WORK" >&2
  exit 1
fi
# The first line of a new release's notes, until the maintainer has tested it
# (scripts/mark-tested.sh removes it). Keep it one line.
BETA_LINE="> **Beta:** this release hasn't been tested on real Macs and Windows PCs yet. This note is removed once it has. If something goes wrong, roll back in TwoToned Settings › Updates, or install the previous release below."
