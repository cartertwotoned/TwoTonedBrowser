#!/usr/bin/env bash
# Applies TwoToned branding, settings and patches to the Firefox source.
# Safe to run again: branding is replaced and patches already applied are skipped.
source "$(dirname "$0")/common.sh"
[[ -f "$TT_SRC/mach" ]] || { echo "Run scripts/fetch-source.sh first" >&2; exit 1; }

dest="$TT_SRC/browser/branding/twotoned"
rm -rf "$dest"
cp -R "$TT_REPO/branding/twotoned" "$dest"
mkdir -p "$dest/distribution"
cp "$TT_REPO/settings/policies.json" "$dest/distribution/policies.json"

# TwoToned's own features (registered by patches/0006-twotoned-component.patch)
rm -rf "$TT_SRC/browser/components/twotoned"
cp -R "$TT_REPO/components/twotoned" "$TT_SRC/browser/components/twotoned"

# Built-in TwoToned themes (registered by patches/0005-twotoned-themes.patch)
for theme in "$TT_REPO"/themes/*/; do
  name="$(basename "$theme")"
  rm -rf "$TT_SRC/browser/themes/addons/$name"
  cp -R "$theme" "$TT_SRC/browser/themes/addons/$name"
done

# Firefox's fox illustrations (error pages, Settings, Passwords) become TwoToned's logo.
for fox in toolkit/themes/shared/illustrations/{kit-concerned,kit-confetti,kit-happy,kit-holding-lock,kit-in-circle,kit-sympathetic,no-connection,security-error}.svg \
  toolkit/components/satchel/megalist/content/icons/cpm-fox-illustration.svg; do
  [[ -f "$TT_SRC/$fox" ]] || { echo "Missing $fox: check the illustration list in prepare.sh" >&2; exit 1; }
  cp "$TT_REPO/branding/illustrations/twotoned-illustration.svg" "$TT_SRC/$fox"
done

prefs="$dest/pref/firefox-branding.js"
{
  echo
  echo "// ===== arkenfox user.js $(cat "$TT_REPO/settings/arkenfox/VERSION") (MIT License, see settings/arkenfox/LICENSE.txt) ====="
  sed 's/^user_pref(/pref(/' "$TT_REPO/settings/arkenfox/user.js"
  echo
  echo "// ===== TwoToned overrides ====="
  cat "$TT_REPO/settings/twotoned.js"
  echo
  echo "pref(\"twotoned.version\", \"$(tr -d '[:space:]' < "$TT_REPO/VERSION")\", locked);"
} >> "$prefs"

# Applied patches are recorded with a checksum, so a patch is never applied
# twice: checking by reverse-applying fails once a later patch changes lines
# next to an earlier one. A source tree prepared before the record existed is
# checked the old way.
stamp="$TT_SRC/.twotoned-patches"
touch "$stamp"
shopt -s nullglob
for p in "$TT_REPO"/patches/*.patch; do
  name="$(basename "$p")"
  sum="$(sha256 "$p")"
  recorded="$(awk -v n="$name" '$1 == n { print $2 }' "$stamp")"
  if [[ "$recorded" == "$sum" ]]; then
    echo "Already applied: $name"
  elif [[ -n "$recorded" ]]; then
    echo "$name changed after it was applied. Restore the files it touches to" >&2
    echo "the original Firefox source, remove its line from $stamp, then run" >&2
    echo "this again (later patches touching the same files need the same)." >&2
    exit 1
  elif patch -d "$TT_SRC" -p1 -R -s -f --dry-run < "$p" >/dev/null 2>&1; then
    echo "Already applied: $name"
    echo "$name $sum" >> "$stamp"
  else
    echo "Applying: $name"
    patch -d "$TT_SRC" -p1 -s -f --no-backup-if-mismatch < "$p"
    echo "$name $sum" >> "$stamp"
  fi
done
echo "Prepared $TT_SRC for $TT_TARGET"
