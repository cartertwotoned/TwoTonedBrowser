/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Download quarantine: a finished download is held back when it came from a
 * risky site, until you choose Allow or Delete in the downloads panel.
 *
 * - Any file from a dangerous site (on the list TwoTonedSafety checks, or
 *   reported by a service the user added a key for).
 * - Files that can run code (apps, installers, disk images, archives,
 *   scripts, macro documents) from a lookalike address or a brand new site.
 *
 * "Came from" means the file's address, any address it was redirected
 * through, the page that linked to it, or the page open in the tab. Files are
 * held even when the site was let through after a warning: opening a page
 * anyway isn't the same as trusting what it hands you.
 *
 * This uses Firefox's own holding area for blocked downloads (patch
 * 0012-download-quarantine.patch calls check() from DownloadIntegration's
 * reputation check). A held file stays as an unusable .part file until you
 * decide. Everything is checked on your computer, apart from the registry
 * lookup for new sites that TwoTonedDomainAge already does for pages (if
 * turned on, and never from private windows or burner tabs).
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
  TwoTonedDomainAge: "resource:///modules/twotoned/TwoTonedDomainAge.sys.mjs",
  TwoTonedLookalike: "resource:///modules/twotoned/TwoTonedLookalike.sys.mjs",
  TwoTonedSafety: "resource:///modules/twotoned/TwoTonedSafety.sys.mjs",
  SAFETY_PREFS: "resource:///modules/twotoned/TwoTonedSafety.sys.mjs",
  siteOf: "resource:///modules/twotoned/TwoTonedSafety.sys.mjs",
});

const LOOKUP_WAIT_MS = 4000; // how long a finished download waits for a registry

/** Files that can run code or carry something that does. */
const RUNS_CODE = new Set([
  // macOS apps, installers and disk images
  "app", "dmg", "pkg", "mpkg", "iso", "img", "sparseimage", "dylib", "kext", "plugin", "prefpane",
  "saver", "qlgenerator", "mdimporter", "osax", "workflow", "action",
  // Archives (can hold any of these)
  "zip", "7z", "rar", "tar", "gz", "tgz", "bz2", "tbz", "xz", "txz", "zst", "cpio", "xar", "cab",
  // Scripts and things that open a terminal or run commands
  "command", "tool", "sh", "bash", "zsh", "csh", "fish", "terminal", "scpt", "scptd",
  "applescript", "jar", "py", "pyc", "pl", "rb", "php", "js", "mjs", "jse", "vbs", "vbe", "wsf",
  "ps1", "psm1", "bat", "cmd", "fileloc", "inetloc", "webloc", "url", "desktop",
  // Windows and Linux programs
  "exe", "msi", "msix", "appx", "scr", "com", "cpl", "lnk", "hta", "reg", "dll", "deb", "rpm",
  "appimage", "run", "bin", "elf",
  // Android
  "apk", "xapk", "aab",
  // Documents with macros, and pages that can build a file once opened
  "docm", "dotm", "xlsm", "xltm", "xlam", "pptm", "potm", "ppam", "html", "htm",
]);

/** Whether a file name looks like something that can run code. */
export function runsCode(filename) {
  let name = String(filename ?? "").toLowerCase();
  let dot = name.lastIndexOf(".");
  if (dot <= 0) {
    return true; // no extension: could be a program
  }
  return RUNS_CODE.has(name.slice(dot + 1));
}

function spec(value) {
  try {
    if (value instanceof Ci.nsIURI) {
      return value.spec;
    }
    if (typeof value == "string") {
      return value;
    }
  } catch {}
  return null;
}

/** An http(s) address for a URL: blob:https://site/… counts as https://site/. */
function webURL(url) {
  try {
    let parsed = new URL(url);
    if (parsed.protocol == "blob:") {
      parsed = new URL(parsed.pathname);
    }
    return ["http:", "https:"].includes(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}

/** Every address a download came from or through. */
export function sourcesOf(download) {
  let urls = [download.source?.url, download.source?.originalUrl];

  try {
    let redirects = download.saver?.getRedirects?.();
    for (let entry of redirects?.enumerate?.() ?? []) {
      entry = entry.QueryInterface?.(Ci.nsIRedirectHistoryEntry) ?? entry;
      urls.push(spec(entry.principal?.URI), spec(entry.referrerURI));
    }
  } catch {}

  let referrer = download.source?.referrerInfo;
  if (referrer instanceof Ci.nsIReferrerInfo) {
    urls.push(spec(referrer.originalReferrer), spec(referrer.computedReferrer));
  } else {
    urls.push(spec(referrer));
  }

  try {
    let context = BrowsingContext.get(download.source?.browsingContextId);
    urls.push(spec(context?.top?.currentWindowGlobal?.documentURI));
  } catch {}

  return [...new Set(urls.map(webURL).filter(Boolean))];
}

const SEVERITY = { listed: 3, reported: 3, lookalike: 2, new: 1 };

export const TwoTonedDownloads = {
  get enabled() {
    return Services.prefs.getBoolPref(lazy.SAFETY_PREFS.downloads, true);
  },

  /** Looks up when the sites' domains were registered, if not known yet. */
  async _lookUpAges(urls, isPrivate, userContextId) {
    if (
      !lazy.TwoTonedSafety.newDomainsEnabled ||
      !lazy.TwoTonedSafety.mayLookUp(isPrivate, userContextId)
    ) {
      return;
    }
    let sites = new Set();
    for (let url of urls) {
      let host = new URL(url).hostname;
      let site = lazy.siteOf(host);
      if (
        !lazy.TwoTonedLookalike.isWellKnown(host) &&
        lazy.TwoTonedDomainAge.needsLookup(site, isPrivate)
      ) {
        sites.add(site);
      }
    }
    if (!sites.size) {
      return;
    }
    let lookups = [...sites].map(site => lazy.TwoTonedDomainAge.lookUp(site, isPrivate));
    await Promise.race([
      Promise.all(lookups),
      new Promise(resolve => lazy.setTimeout(resolve, LOOKUP_WAIT_MS)),
    ]);
  },

  /**
   * Why a download should be held: { kind, host, ... } as
   * TwoTonedSafety.assess() gives it, or null.
   */
  async reason(download) {
    if (!this.enabled) {
      return null;
    }
    let isPrivate = !!download.source?.isPrivate;
    let urls = sourcesOf(download);
    let filename = PathUtils.filename(download.target?.path ?? "");
    // Settings › Safety › Downloads to hold:
    //   dangerous: only files from dangerous or reported sites
    //   standard:  also apps, installers and scripts from lookalike or new sites
    //   strict:    any file from lookalike or new sites
    let level = Services.prefs.getStringPref("twotoned.safety.downloadLevel", "standard");
    let risky = level == "strict" || (level != "dangerous" && runsCode(filename));
    if (risky) {
      await this._lookUpAges(urls, isPrivate, download.source?.userContextId ?? 0);
    }
    let worst = null;
    for (let url of urls) {
      let found = lazy.TwoTonedSafety.assess(url, isPrivate, { ignoreAllowances: true });
      let dangerous = ["listed", "reported"].includes(found?.kind);
      if (!found || (!dangerous && !risky)) {
        continue;
      }
      if (!worst || SEVERITY[found.kind] > SEVERITY[worst.kind]) {
        worst = found;
      }
    }
    return worst;
  },

  /**
   * Called by DownloadIntegration.shouldBlockForReputationCheck: a result
   * in its format ({ shouldBlock, verdict }) to hold the file, or null to
   * leave it to Firefox. The verdict picks the wording in the downloads
   * panel (changed in downloads.ftl by the same patch, in words that also
   * fit Safe Browsing's verdicts when the user added a Google key).
   */
  async check(download) {
    let reason = await this.reason(download);
    if (!reason) {
      return null;
    }
    let verdicts = {
      listed: Ci.nsIApplicationReputationService.VERDICT_DANGEROUS,
      reported: Ci.nsIApplicationReputationService.VERDICT_DANGEROUS,
      lookalike: Ci.nsIApplicationReputationService.VERDICT_POTENTIALLY_UNWANTED,
      new: Ci.nsIApplicationReputationService.VERDICT_UNCOMMON,
    };
    console.info(`TwoToned: held a download from ${reason.host} (${reason.kind} site).`);
    return { shouldBlock: true, verdict: verdicts[reason.kind] };
  },
};
