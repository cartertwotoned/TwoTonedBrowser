/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Per-site choices from the TwoToned menu. All of them apply to a whole site
 * (its base domain, e.g. example.com covers www.example.com too).
 *
 * - Trusted: keeps the site's cookies and logins when TwoToned closes (every
 *   other site's are deleted). This is Firefox's "persist-data-on-shutdown"
 *   exception, so it matches Firefox's Manage Exceptions dialog. Trusting a
 *   site from the menu also keeps its camera, mic and location permissions.
 * - Keep permissions: its remembered camera, mic and location permissions
 *   don't expire (see TwoTonedPermissions).
 * - Clipboard quiet: no clipboard alerts for the site (alerts are on for every
 *   site, trusted or not, until you stop them).
 * - Clipboard clear: what you copy from a trusted site is cleared like any
 *   other site's (if clearing is on). Trusted sites are skipped otherwise.
 * - Relaxed: lighter fingerprinting protection, for sites that look or work
 *   wrong with it on.
 * - Fixed: relaxed, plus no tracking protection and no link cleaning.
 *
 * Private windows keep the strongest protection: normal-window choices don't
 * apply there. A site can be relaxed inside private windows, but only until
 * TwoToned closes, and nothing about it is written to disk.
 *
 * Firefox's exception prefs are set on the default branch, which is never
 * saved, and rebuilt from TwoToned's lists at every start.
 */

const KEEP_DATA_PERM = "persist-data-on-shutdown";
const KEEP_PERMS_PERM = "twotoned-keep-permissions";
const CLIPBOARD_QUIET_PERM = "twotoned-clipboard-quiet";
const CLIPBOARD_CLEAR_PERM = "twotoned-clipboard-clear";
const ALL_TYPES = [KEEP_DATA_PERM, KEEP_PERMS_PERM, CLIPBOARD_QUIET_PERM, CLIPBOARD_CLEAR_PERM];

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  TwoTonedPermissions: "resource:///modules/twotoned/TwoTonedPermissions.sys.mjs",
});
const RELAXED_PREF = "twotoned.sites.relaxed";
const FIXED_PREF = "twotoned.sites.fixed";
const FPP_OVERRIDES_PREF = "privacy.fingerprintingProtection.granularOverrides";
const RFP_EXEMPT_PREF = "privacy.resistFingerprinting.exemptedDomains";
const STRIP_ALLOW_PREF = "privacy.query_stripping.allow_list";
const RFP_EXEMPT_NONE = "*.example.invalid";

export const SITES_TOPIC = "twotoned-sites-changed";

function readList(pref) {
  return Services.prefs
    .getStringPref(pref, "")
    .split(",")
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);
}

function writeList(pref, list) {
  Services.prefs.setStringPref(pref, [...new Set(list)].sort().join(","));
}

function principalFor(site) {
  return Services.scriptSecurityManager.createContentPrincipalFromOrigin(`https://${site}`);
}

function setDefault(pref, value) {
  let defaults = Services.prefs.getDefaultBranch("");
  if (defaults.getStringPref(pref, "") != value) {
    defaults.setStringPref(pref, value);
  }
  if (Services.prefs.prefHasUserValue(pref)) {
    Services.prefs.clearUserPref(pref);
  }
}

export const TwoTonedSites = {
  _initialized: false,
  /** Sites relaxed in private windows, until TwoToned closes. */
  _privateRelaxed: new Set(),

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    // Rebuild Firefox's exception prefs from TwoToned's lists, in case they
    // were edited by hand or by an older version.
    this._syncExceptions();
  },

  /**
   * The site for a URI: its base domain (or host for IP addresses and
   * localhost). Null for anything that isn't a website.
   */
  siteForURI(uri) {
    if (!uri || !["http", "https"].includes(uri.scheme)) {
      return null;
    }
    try {
      return Services.eTLD.getBaseDomain(uri).toLowerCase();
    } catch {
      return uri.host ? uri.host.toLowerCase() : null;
    }
  },

  // ---- Trusted sites and per-site toggles ----

  _has(site, type) {
    return (
      Services.perms.testExactPermissionFromPrincipal(principalFor(site), type) ==
      Services.perms.ALLOW_ACTION
    );
  },

  _set(site, type, on) {
    if (on) {
      Services.perms.addFromPrincipal(principalFor(site), type, Services.perms.ALLOW_ACTION);
    } else {
      Services.perms.removeFromPrincipal(principalFor(site), type);
    }
  },

  isTrusted(site) {
    return this._has(site, KEEP_DATA_PERM);
  },

  /** The menu's Trusted site switch: keep cookies and permissions (or stop keeping them). */
  setTrusted(site, trusted) {
    this._set(site, KEEP_DATA_PERM, trusted);
    if (!trusted) {
      this._set(site, CLIPBOARD_CLEAR_PERM, false);
    }
    this.setKeepPermissions(site, trusted, { notify: false });
    this._notify();
  },

  setKeepCookies(site, on) {
    this._set(site, KEEP_DATA_PERM, on);
    this._notify();
  },

  keepsPermissions(site) {
    return this._has(site, KEEP_PERMS_PERM);
  },

  setKeepPermissions(site, on, { notify = true } = {}) {
    this._set(site, KEEP_PERMS_PERM, on);
    for (let perm of lazy.TwoTonedPermissions.forSite(site)) {
      if (perm.capability != Services.perms.ALLOW_ACTION) {
        continue;
      }
      if (on && perm.expireType == Services.perms.EXPIRE_TIME) {
        // Make expiring permissions lasting again.
        Services.perms.addFromPrincipal(perm.principal, perm.type, Services.perms.ALLOW_ACTION);
      }
    }
    if (!on) {
      lazy.TwoTonedPermissions.applyToAll();
    }
    if (notify) {
      this._notify();
    }
  },

  isClipboardQuiet(site) {
    return this._has(site, CLIPBOARD_QUIET_PERM);
  },

  setClipboardQuiet(site, on) {
    this._set(site, CLIPBOARD_QUIET_PERM, on);
    this._notify();
  },

  /** Whether to clear what you copy from this site, when clearing is on. */
  clearsClipboard(site) {
    return !this.isTrusted(site) || this._has(site, CLIPBOARD_CLEAR_PERM);
  },

  setClearClipboard(site, on) {
    this._set(site, CLIPBOARD_CLEAR_PERM, on);
    this._notify();
  },

  /**
   * Every site with a TwoToned or keep-data exception, with its toggles.
   * Trusted sites (keepCookies or keepPermissions) are listed in Settings with
   * their toggles; sites with only clipboardQuiet are listed separately.
   * @returns {Array<{site, keepCookies, keepPermissions, clipboardQuiet, clearClipboard}>}
   */
  listExceptions() {
    let sites = new Map();
    for (let perm of Services.perms.getAllByTypes(ALL_TYPES)) {
      if (perm.capability != Services.perms.ALLOW_ACTION || !perm.principal.isContentPrincipal) {
        continue;
      }
      let site = perm.principal.host;
      if (!sites.has(site)) {
        sites.set(site, {
          site,
          keepCookies: false,
          keepPermissions: false,
          clipboardQuiet: false,
          clearClipboard: false,
        });
      }
      let entry = sites.get(site);
      entry.keepCookies ||= perm.type == KEEP_DATA_PERM;
      entry.keepPermissions ||= perm.type == KEEP_PERMS_PERM;
      entry.clipboardQuiet ||= perm.type == CLIPBOARD_QUIET_PERM;
      entry.clearClipboard ||= perm.type == CLIPBOARD_CLEAR_PERM;
    }
    return [...sites.values()].sort((a, b) => a.site.localeCompare(b.site));
  },

  /** Removes every TwoToned choice for a site. */
  forget(site) {
    for (let type of ALL_TYPES) {
      Services.perms.removeFromPrincipal(principalFor(site), type);
    }
    lazy.TwoTonedPermissions.applyToAll();
    this._notify();
  },

  // ---- Relaxed fingerprinting protection ----

  isRelaxed(site, isPrivate = false) {
    return isPrivate ? this._privateRelaxed.has(site) : readList(RELAXED_PREF).includes(site);
  },

  setRelaxed(site, relaxed, isPrivate = false) {
    if (isPrivate) {
      if (relaxed) {
        this._privateRelaxed.add(site);
      } else {
        this._privateRelaxed.delete(site);
      }
    } else {
      let list = readList(RELAXED_PREF).filter(s => s != site);
      writeList(RELAXED_PREF, relaxed ? [...list, site] : list);
    }
    this._syncExceptions();
    this._notify();
  },

  listRelaxed() {
    return readList(RELAXED_PREF);
  },

  // ---- Fix this page ----

  isFixed(site) {
    return readList(FIXED_PREF).includes(site);
  },

  setFixed(site, fixed) {
    let list = readList(FIXED_PREF).filter(s => s != site);
    writeList(FIXED_PREF, fixed ? [...list, site] : list);
    // Tracking protection off for the site, the same exception as Firefox's
    // shield switch. A base-domain permission covers its subdomains.
    let principal = principalFor(site);
    if (fixed) {
      Services.perms.addFromPrincipal(principal, "trackingprotection", Services.perms.ALLOW_ACTION);
    } else {
      Services.perms.removeFromPrincipal(principal, "trackingprotection");
    }
    this._syncExceptions();
    this._notify();
  },

  listFixed() {
    return readList(FIXED_PREF);
  },

  /** Writes Firefox's fingerprinting and link-cleaning exceptions from TwoToned's lists. */
  _syncExceptions() {
    let fixed = readList(FIXED_PREF);
    let lighter = [...new Set([...readList(RELAXED_PREF), ...fixed])].sort();

    // Normal windows use fingerprinting protection (FPP), with per-site overrides.
    let overrides = lighter.flatMap(site => [
      { firstPartyDomain: site, overrides: "-AllTargets" },
      { firstPartyDomain: site, thirdPartyDomain: "*", overrides: "-AllTargets" },
    ]);
    setDefault(FPP_OVERRIDES_PREF, overrides.length ? JSON.stringify(overrides) : "");

    // Private windows use the stronger resist-fingerprinting mode (RFP), whose
    // only exceptions are the ones made in private windows this session.
    let exempt = [...this._privateRelaxed].flatMap(site => [site, `*.${site}`]);
    setDefault(RFP_EXEMPT_PREF, exempt.join(",") || RFP_EXEMPT_NONE);

    setDefault(STRIP_ALLOW_PREF, fixed.join(","));
  },

  _notify() {
    Services.obs.notifyObservers(null, SITES_TOPIC);
  },
};
