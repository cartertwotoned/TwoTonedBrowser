#!/usr/bin/env bash
# Checks that SHA256SUMS (downloaded by fetch-source.sh, and used there to
# check the Firefox source) is signed by Mozilla's release key.
#
# The key comes from Mozilla's server too, so it's only trusted if its main
# key is the one pinned here: Mozilla Software Releases <release@mozilla.com>,
# from the KEY file published next to every release. The signing subkeys
# change over the years; the main key doesn't.
#
# Needs gpg. Without it, this warns and stops, unless TT_REQUIRE_GPG=1 (set on
# GitHub), where it fails.
source "$(dirname "$0")/common.sh"
MOZILLA_RELEASE_KEY="14F26682D0916CDD81E37B6D61B7B526D98F0353"

cd "$TT_WORK/downloads"
if ! command -v gpg >/dev/null 2>&1; then
  if [[ "${TT_REQUIRE_GPG:-0}" == 1 ]]; then
    echo "gpg is needed to check Mozilla's signature on the Firefox source." >&2
    exit 1
  fi
  echo "Note: gpg isn't installed, so Mozilla's signature on the source wasn't checked (only its checksum)." >&2
  echo "      Install it (brew install gnupg) to check it too." >&2
  exit 0
fi
base="https://archive.mozilla.org/pub/firefox/releases/$FIREFOX_VERSION"
curl -sSfL -o SHA256SUMS.asc "$base/SHA256SUMS.asc"
curl -sSfL -o KEY "$base/KEY"
home="$(mktemp -d)"
trap 'rm -rf "${home:?}"' EXIT
# KEY holds old, expired subkeys too, so gpg may report import problems:
# only the signature check below decides.
gpg --homedir "$home" --batch --quiet --import KEY 2>"$home/import.log" || true
status="$(gpg --homedir "$home" --batch --status-fd 1 --verify SHA256SUMS.asc SHA256SUMS 2>"$home/verify.log" || true)"
# VALIDSIG's last field is the main key the signing subkey belongs to.
signer="$(awk '$2 == "VALIDSIG" { print $NF }' <<<"$status")"
if [[ "$signer" != "$MOZILLA_RELEASE_KEY" ]]; then
  echo "SHA256SUMS for Firefox $FIREFOX_VERSION isn't signed by Mozilla's release key. Not building it." >&2
  cat "$home/import.log" "$home/verify.log" >&2
  rm -f SHA256SUMS
  exit 1
fi
echo "Mozilla's signature OK"
