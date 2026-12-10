#!/usr/bin/env bash
# Prints the GitHub release notes for a version: its section of CHANGELOG.md,
# then where it runs. Fails if CHANGELOG.md has no section for it.
#
#   scripts/release-notes.sh VERSION [--windows]
#
# --windows adds the line about the Windows installer (release.sh passes it
# when the release has one).
source "$(dirname "$0")/common.sh"

version="${1:?usage: release-notes.sh VERSION [--windows]}"
changes="$(awk -v v="## $version" '
  $0 == v { on = 1; next }
  on && /^## / { exit }
  on { print }
' "$TT_REPO/CHANGELOG.md" | sed -e '/./,$!d' | sed -e ':a' -e '/^\n*$/{$d;N;ba' -e '}')"
if [[ -z "$changes" ]]; then
  echo "CHANGELOG.md has no '## $version' section. Add one before releasing." >&2
  exit 1
fi

echo "$changes"
echo
echo "---"
echo
echo "Built on Firefox $FIREFOX_VERSION, for Macs with Apple Silicon. The app is unsigned: see the README for how to open it the first time."
if [[ "${2:-}" == --windows ]]; then
  echo
  echo "The Windows installer is experimental and not supported yet."
fi
