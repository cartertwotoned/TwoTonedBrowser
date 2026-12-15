#!/usr/bin/env python3
"""Shows which entries in TwoToned's dangerous-site lists sit under well-known
sites, to spot shared hosts (link redirectors, click trackers) that would
warn on ordinary email links. Run it before changing LISTS or SHARED_HOSTS in
components/twotoned/TwoTonedSafety.sys.mjs.

    python3 scripts/check-list-overlap.py [--all]

Prints entries with at most 3 labels (like a.rs6.net) under a site in
data/top-sites.txt, grouped by site, with the most entries first, and marks
the ones TwoToned already lets through. --all also prints longer entries.
Downloads the lists; nothing else is sent anywhere.
"""
import re
import sys
import urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SAFETY = ROOT / "components/twotoned/TwoTonedSafety.sys.mjs"
TOP_SITES = ROOT / "components/twotoned/data/top-sites.txt"


def module_lists():
    text = SAFETY.read_text()
    block = text[text.index("export const LISTS") :]
    block = block[: block.index("];")]
    return re.findall(r'id: "([^"]+)".*?url: "([^"]+)"', block, re.S)


def shared_hosts():
    text = SAFETY.read_text()
    block = text[text.index("const SHARED_HOSTS") :]
    block = block[: block.index("];")]
    return re.findall(r'^\s*"([^"]+)",', block, re.M)


def entries(url):
    request = urllib.request.Request(url, headers={"User-Agent": "list-overlap-check"})
    with urllib.request.urlopen(request, timeout=60) as response:
        for line in response.read().decode("utf-8", "replace").splitlines():
            line = line.strip().lower()
            if not line or line.startswith(("#", "!")):
                continue
            yield line.lstrip("*.").split()[-1]


def main():
    show_all = "--all" in sys.argv
    top = {line.strip().lower() for line in TOP_SITES.read_text().splitlines() if line.strip()}
    shared = shared_hosts()
    found = defaultdict(set)
    for list_id, url in module_lists():
        count = 0
        for entry in entries(url):
            count += 1
            labels = entry.split(".")
            if not show_all and len(labels) > 3:
                continue
            for i in range(1, len(labels) - 1):
                parent = ".".join(labels[i:])
                if parent in top:
                    found[parent].add((entry, list_id))
                    break
        print(f"{list_id}: {count} entries", file=sys.stderr)
    # One line per site: how many entries, up to 4 examples. Sites with many
    # entries are usually free hosting (each entry is someone's phishing
    # page); a few entries under a mail or link service are worth a look.
    for site, hits in sorted(found.items(), key=lambda kv: (-len(kv[1]), kv[0])):
        names = sorted({entry for entry, _ in hits})
        through = [n for n in names if any(n == h or n.endswith("." + h) for h in shared)]
        note = f"  [{len(through)} let through as shared hosts]" if through else ""
        print(f"{site:28} {len(names):6}  {', '.join(names[:4])}{note}")


if __name__ == "__main__":
    main()
