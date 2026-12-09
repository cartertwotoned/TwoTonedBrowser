#!/usr/bin/env bash
# Builds and packages TwoToned Browser. Output goes to $TT_WORK/dist:
# a .dmg on macOS; on Windows a setup .exe (Firefox's packaging step builds
# it with NSIS, which the build downloads) and a .zip of the same files.
# On Windows, run this from the MozillaBuild shell (C:\mozilla-build\start-shell.bat).
source "$(dirname "$0")/common.sh"
if [[ "$TT_TARGET" == windows-* && -z "${MOZILLABUILD:-}" && ! -d /c/mozilla-build && ! -d C:/mozilla-build ]]; then
  echo "Install MozillaBuild first, then run this from its shell (see README, Building on Windows)." >&2
  exit 1
fi
PYTHON="${PYTHON:-$(command -v python3.12 || command -v python3)}"
export MOZCONFIG="$TT_REPO/mozconfigs/$TT_TARGET"
cd "$TT_SRC"
"$PYTHON" ./mach --no-interactive build
"$PYTHON" ./mach --no-interactive package
if [[ "$TT_TARGET" == macos-* ]]; then
  for dmg in "$TT_OBJDIR"/dist/*.dmg; do
    bash "$TT_REPO/scripts/adhoc-sign-dmg.sh" "$dmg"
  done
fi
mkdir -p "$TT_WORK/dist"
find "$TT_OBJDIR/dist" -maxdepth 1 \( -name '*.dmg' -o -name '*.zip' -o -name '*.installer.exe' \) -exec cp {} "$TT_WORK/dist/" \;
ls -la "$TT_WORK/dist"
if [[ "$TT_TARGET" == windows-* ]] && ! compgen -G "$TT_WORK/dist/*.installer.exe" >/dev/null; then
  echo "The build finished but made no installer (.installer.exe). Check the packaging output above for NSIS errors." >&2
  exit 1
fi
