#!/usr/bin/env bash
# Prints the GitHub release notes for a version: its section of CHANGELOG.md,
# then where it runs. Fails if CHANGELOG.md has no section for it.
#
#   scripts/release-notes.sh VERSION [--windows]
#
# --windows says the release includes Windows (release.sh passes it when the
# release has a Windows installer).
#
# Every new release starts with the beta line (BETA_LINE). Once the
# maintainer has installed and tested it, scripts/mark-tested.sh removes it
# from the release on GitHub (see RELEASING.md).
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

echo "$BETA_LINE"
echo
echo "$changes"
echo
echo "---"
echo
if [[ "${2:-}" == --windows ]]; then
  echo "Built on Firefox $FIREFOX_VERSION, for Macs with Apple Silicon and 64-bit Windows. The apps are unsigned: see the README for how to open them the first time."
else
  echo "Built on Firefox $FIREFOX_VERSION, for Macs with Apple Silicon. The app is unsigned: see the README for how to open it the first time."
fi
