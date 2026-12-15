#!/usr/bin/env bash
# Removes the beta note from a published release once the maintainer has
# installed and tested it on their devices. Only run it when they say so.
#
#   scripts/mark-tested.sh [VERSION]   (default: VERSION in the repo)
source "$(dirname "$0")/common.sh"
version="${1:-$(tr -d '[:space:]' < "$TT_REPO/VERSION")}"
tag="v$version"
body="$(gh release view "$tag" --json body --jq .body)"
if ! grep -qxF -- "$BETA_LINE" <<<"$body"; then
  echo "$tag has no beta note; nothing to change."
  exit 0
fi
notes="$(mktemp)"
trap 'rm -f "$notes"' EXIT
# Drop the beta line and the blank line after it.
awk -v beta="$BETA_LINE" 'skip && $0 == "" { skip = 0; next } $0 == beta { skip = 1; next } { skip = 0; print }' <<<"$body" > "$notes"
gh release edit "$tag" --notes-file "$notes" >/dev/null
echo "Removed the beta note from $tag."
