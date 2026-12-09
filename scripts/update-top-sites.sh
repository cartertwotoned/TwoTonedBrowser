#!/usr/bin/env bash
# Refreshes components/twotoned/data/top-sites.txt: the 10,000 most linked-to
# sites from the Majestic Million (CC BY 3.0, https://majestic.com/reports/majestic-million).
# TwoTonedLookalike.sys.mjs warns about addresses that imitate these.
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
out="$repo/components/twotoned/data/top-sites.txt"
mkdir -p "$(dirname "$out")"
{
  echo "# The 10,000 most linked-to sites, in rank order, from the Majestic Million"
  echo "# (https://majestic.com/reports/majestic-million), licensed CC BY 3.0"
  echo "# (https://creativecommons.org/licenses/by/3.0/). Downloaded $(date -u +%Y-%m-%d)."
  echo "# Refresh with scripts/update-top-sites.sh."
  curl -fsSL https://downloads.majestic.com/majestic_million.csv 2>/dev/null |
    head -10001 | tail -n +2 | cut -d, -f3 | tr 'A-Z' 'a-z' || true
} > "$out.tmp"
count="$(grep -vc '^#' "$out.tmp")"
if [[ "$count" -lt 9000 ]]; then
  echo "Only $count sites downloaded; keeping the old list" >&2
  rm -f "$out.tmp"
  exit 1
fi
mv "$out.tmp" "$out"
echo "Wrote $count sites to $out"
