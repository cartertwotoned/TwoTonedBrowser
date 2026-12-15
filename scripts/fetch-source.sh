#!/usr/bin/env bash
# Downloads and verifies the Firefox release source named in firefox-version.txt.
source "$(dirname "$0")/common.sh"
if [[ -f "$TT_SRC/mach" ]]; then
  echo "Firefox $FIREFOX_VERSION source already at $TT_SRC"
  exit 0
fi
base="https://archive.mozilla.org/pub/firefox/releases/$FIREFOX_VERSION"
tarball="firefox-$FIREFOX_VERSION.source.tar.xz"
mkdir -p "$TT_WORK/downloads" "$TT_WORK/src"
cd "$TT_WORK/downloads"
if [[ ! -f "$tarball" ]]; then
  curl -sSfL -o "$tarball.part" "$base/source/$tarball"
  mv "$tarball.part" "$tarball"
fi
curl -sSfL -o SHA256SUMS "$base/SHA256SUMS"
bash "$TT_REPO/scripts/verify-source-signature.sh"
expected="$(grep " source/$tarball\$" SHA256SUMS | awk '{print $1}')"
actual="$(sha256 "$tarball")"
if [[ -z "$expected" || "$expected" != "$actual" ]]; then
  echo "Checksum mismatch for $tarball" >&2
  rm -f "$tarball"
  exit 1
fi
echo "Checksum OK, extracting"
if [[ "$TT_TARGET" == windows-* ]]; then
  # MozillaBuild's tar fails to start xz on GitHub's Windows machines
  # ("Cannot fork"), so Python unpacks it there instead.
  "${PYTHON:-python3}" -c 'import sys, tarfile; tarfile.open(sys.argv[1]).extractall(sys.argv[2], **({"filter": "data"} if hasattr(tarfile, "data_filter") else {}))' "$tarball" "$TT_WORK/src"
else
  tar -xJf "$tarball" -C "$TT_WORK/src"
fi
