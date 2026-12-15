#!/usr/bin/env bash
# Runs TwoToned's tests (components/twotoned/test/xpcshell) against the last
# build, with the xpcshell it made: scripts/run-tests.sh [test_name.js ...]
source "$(dirname "$0")/common.sh"
dist="$TT_OBJDIR/dist"
resources="$dist/TwoToned.app/Contents/Resources"
[[ -x "$dist/bin/xpcshell" && -d "$resources" ]] || { echo "Build TwoToned first (scripts/build.sh)." >&2; exit 1; }
tests="$TT_REPO/components/twotoned/test/xpcshell"
cd "$tests"
files=("$@")
[[ ${#files[@]} -gt 0 ]] || files=(test_*.js)
failed=0
for file in "${files[@]}"; do
  echo "$file"
  # Each test in its own empty profile folder.
  profile="$(mktemp -d)"
  set +e
  XPCSHELL_TEST_PROFILE_DIR="$profile" "$dist/bin/xpcshell" -g "$resources" -a "$resources/browser" \
    -f head.js -f "$file" -e 'run_tasks();' > "$profile.log" 2>&1
  status=$?
  set -e
  # The expected errors from refused updates and the like are left out.
  grep -E "^  |FAIL|JavaScript error" "$profile.log"
  # A release build's xpcshell always exits 0, so the result line decides.
  if [[ $status -ne 0 ]] || ! grep -qE "^  [0-9]+ checks, 0 failed$" "$profile.log"; then
    failed=1
    grep -q " checks, " "$profile.log" || { echo "  (didn't finish; exit $status)"; tail -5 "$profile.log"; }
  fi
  rm -f "${profile:?}.log"
  rm -rf "${profile:?}"
done
[[ $failed == 0 ]] && echo "All tests passed." || { echo "Some tests failed." >&2; exit 1; }
