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
 *
 * Sync: the per-site choices above are Firefox permissions, which Sync never
 * carries, so they're mirrored into twotoned.sites.synced (a synced pref).
 * Changes here update it; a change arriving from another device updates the
 * permissions. The first time one arrives, it's merged with this device's
 * choices instead of replacing them, so nothing trusted here is lost.
 * Relaxed and fixed sites are prefs already, and apply as soon as they arrive.
 * Logins (cookies) never sync: each device signs in on its own.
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
const FPP_GLOBAL_PREF = "privacy.fingerprintingProtection.overrides";
export const FINGERPRINTING_LEVEL_PREF = "twotoned.fingerprinting.level";

/**
 * Fingerprinting protection in normal windows ("Strong"): every protection
 * Firefox has (RFPTargets.inc), except the ones that break everyday sites or
 * that you chose yourself. Private windows use resist fingerprinting instead.
 */
export const STRONG_FINGERPRINTING = [
  "+AllTargets",
  // Your own choices: dark mode, accessibility settings, local time, language.
  "-CSSPrefersColorScheme",
  "-CSSPrefersReducedMotion",
  "-CSSPrefersContrast",
  "-CSSPrefersReducedTransparency",
  "-CSSInvertedColors",
  "-UseStandinsForNativeColors",
  "-JSDateTimeUTC",
  "-JSLocale",
  "-JSLocalePrompt",
  "-KeyboardEvents", // shortcuts on keyboards other than US English
  // Canvas is randomized instead: blocking or asking breaks image editors and checks.
  "-CanvasImageExtractionPrompt",
  "-CanvasExtractionFromThirdPartiesIsBlocked",
  "-CanvasExtractionBeforeUserInputIsBlocked",
  // Video calls, streaming, read aloud, games, touch screens.
  "-MediaDevices",
  "-StreamVideoFacingMode",
  "-MediaCapabilities",
  "-SpeechSynthesis",
  "-Gamepad",
  "-TouchEvents",
  // Per-site zoom, sharp images on high-resolution screens, window sizes, storage for offline use.
  "-SiteSpecificZoom",
  "-WindowDevicePixelRatio",
  "-CSSResolution",
  "-RoundWindowSize",
  "-DiskStorageLimit",
].join(",");

/**
 * "Blend in": every protection Firefox has, so you look like everyone else
 * using it, at the cost of your own choices (sites see light mode, UTC time,
 * English, a US keyboard and no zoom). Only canvas blocking and its prompts
 * stay off: canvas is randomized instead, since blocking breaks image editors.
 * TwoToned's own dark websites are off too (TwoTonedDark), because a darkened
 * page can tell.
 */
export const BLEND_IN_FINGERPRINTING = [
  "+AllTargets",
  "-CanvasImageExtractionPrompt",
  "-CanvasExtractionFromThirdPartiesIsBlocked",
  "-CanvasExtractionBeforeUserInputIsBlocked",
].join(",");

/**
 * Firefox's own default protections in release builds (RFPTargetsDefault.inc,
 * leaving out the Nightly-only WebGL ones): what trusted sites get under Strong.
 */
const STANDARD_FOR_SITE = [
  "-AllTargets",
  "+CanvasRandomization",
  "+EfficientCanvasRandomization",
  "+FontVisibilityLangPack",
  "+JSMathFdlibm",
  "+ScreenAvailToResolution",
  "+NavigatorHWConcurrencyTiered",
  "+MaxTouchPointsCollapse",
  "+IMEStyle",
].join(",");
const RFP_EXEMPT_PREF = "privacy.resistFingerprinting.exemptedDomains";
const STRIP_ALLOW_PREF = "privacy.query_stripping.allow_list";
const RFP_EXEMPT_NONE = "*.example.invalid";
const SYNCED_PREF = "twotoned.sites.synced";
const SYNC_MERGED_PREF = "twotoned.sites.syncMerged";

// Short names for the permissions in twotoned.sites.synced.
const SYNC_KEYS = {
  [KEEP_DATA_PERM]: "keep",
  [KEEP_PERMS_PERM]: "perms",
  [CLIPBOARD_QUIET_PERM]: "quiet",
  [CLIPBOARD_CLEAR_PERM]: "clear",
};
const SITE_PATTERN = /^[a-z0-9.-]+$/;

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
    this._syncBounceExceptions();
    this._lastFixed = readList(FIXED_PREF);

    // Relaxed and fixed sites can change under us (Sync, or an import).
    Services.prefs.addObserver(RELAXED_PREF, () => this._syncExceptions());
    Services.prefs.addObserver(FINGERPRINTING_LEVEL_PREF, () => this._syncExceptions());
    Services.prefs.addObserver(FIXED_PREF, () => this._applyFixed());

    // This device's choices are what count at startup; Sync brings others later.
    this._writeSynced();
    Services.prefs.addObserver(SYNCED_PREF, () => this._onSyncedChanged());
    Services.obs.addObserver(this, "perm-changed");
  },

  observe(subject, topic) {
    if (topic == "perm-changed") {
      let perm = subject?.QueryInterface?.(Ci.nsIPermission);
      if (perm && ALL_TYPES.includes(perm.type)) {
        this._scheduleWriteSynced();
      }
      if (perm?.type == KEEP_DATA_PERM) {
        this._syncBounceExceptions();
        if (this.strongFingerprinting) {
          this._syncExceptions();
        }
      }
    }
  },

  // ---- Sync ----

  /** This device's synced choices: { site: ["keep", "perms", ...] }, sorted. */
  _syncedChoices() {
    let choices = {};
    for (let perm of Services.perms.getAllByTypes(ALL_TYPES)) {
      let principal = perm.principal;
      if (
        perm.capability != Services.perms.ALLOW_ACTION ||
        !principal.isContentPrincipal ||
        principal.privateBrowsingId ||
        perm.expireType == Services.perms.EXPIRE_SESSION ||
        !SITE_PATTERN.test(principal.host)
      ) {
        continue;
      }
      (choices[principal.host] ??= []).push(SYNC_KEYS[perm.type]);
    }
    let sorted = {};
    for (let site of Object.keys(choices).sort()) {
      sorted[site] = [...new Set(choices[site])].sort();
    }
    return sorted;
  },

  _readSynced() {
    let parsed;
    try {
      parsed = JSON.parse(Services.prefs.getStringPref(SYNCED_PREF, "") || "{}");
    } catch {
      return {};
    }
    if (!parsed || typeof parsed != "object" || Array.isArray(parsed)) {
      return {};
    }
    let keys = Object.values(SYNC_KEYS);
    let choices = {};
    for (let [site, list] of Object.entries(parsed)) {
      site = String(site).toLowerCase();
      if (SITE_PATTERN.test(site) && Array.isArray(list)) {
        choices[site] = list.filter(key => keys.includes(key));
      }
    }
    return choices;
  },

  _scheduleWriteSynced() {
    if (this._writePending) {
      return;
    }
    this._writePending = true;
    Services.tm.dispatchToMainThread(() => {
      this._writePending = false;
      this._writeSynced();
    });
  },

  _writeSynced() {
    let choices = this._syncedChoices();
    let value = Object.keys(choices).length ? JSON.stringify(choices) : "";
    if (Services.prefs.getStringPref(SYNCED_PREF, "") != value) {
      this._writing = true;
      try {
        Services.prefs.setStringPref(SYNCED_PREF, value);
      } finally {
        this._writing = false;
      }
    }
  },

  /** Choices arrived from another device (or an edit): make the permissions match. */
  _onSyncedChanged() {
    if (this._writing) {
      return;
    }
    let incoming = this._readSynced();
    let local = this._syncedChoices();
    let merge = !Services.prefs.getBoolPref(SYNC_MERGED_PREF, false);
    Services.prefs.setBoolPref(SYNC_MERGED_PREF, true);

    let sites = new Set([...Object.keys(incoming), ...Object.keys(local)]);
    for (let site of sites) {
      for (let [type, key] of Object.entries(SYNC_KEYS)) {
        let has = !!local[site]?.includes(key);
        let want = !!incoming[site]?.includes(key) || (merge && has);
        if (want != has) {
          this._set(site, type, want);
        }
      }
    }
    lazy.TwoTonedPermissions.applyToAll();
    // After a merge this differs from what arrived, and goes back out.
    this._writeSynced();
    this._notify();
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

  /** Fixed sites changed: match the tracking protection exceptions to the list. */
  _applyFixed() {
    let fixed = readList(FIXED_PREF);
    for (let site of fixed) {
      if (!this._lastFixed?.includes(site)) {
        Services.perms.addFromPrincipal(principalFor(site), "trackingprotection", Services.perms.ALLOW_ACTION);
      }
    }
    for (let site of this._lastFixed ?? []) {
      if (!fixed.includes(site)) {
        Services.perms.removeFromPrincipal(principalFor(site), "trackingprotection");
      }
    }
    this._lastFixed = fixed;
    this._syncExceptions();
    this._notify();
  },

  /** Writes Firefox's fingerprinting and link-cleaning exceptions from TwoToned's lists. */
  _syncExceptions() {
    let fixed = readList(FIXED_PREF);
    let lighter = [...new Set([...readList(RELAXED_PREF), ...fixed])].sort();

    // Normal windows use fingerprinting protection (FPP): Firefox's default
    // protections, or Strong. Per-site overrides are relative to that.
    let strong = this.strongFingerprinting;
    let level = this.fingerprintingLevel;
    setDefault(
      FPP_GLOBAL_PREF,
      { strong: STRONG_FINGERPRINTING, blend: BLEND_IN_FINGERPRINTING }[level] ?? ""
    );
    let forSites = (sites, text) =>
      sites.flatMap(site => [
        { firstPartyDomain: site, overrides: text },
        { firstPartyDomain: site, thirdPartyDomain: "*", overrides: text },
      ]);
    let overrides = forSites(lighter, "-AllTargets");
    if (strong) {
      // Trusted sites get Standard. Only under Strong and Blend in: an entry replaces
      // Firefox's own fixes for that site.
      let trusted = this.listTrusted().filter(site => !lighter.includes(site));
      overrides.push(...forSites(trusted, STANDARD_FOR_SITE));
    }
    setDefault(FPP_OVERRIDES_PREF, overrides.length ? JSON.stringify(overrides) : "");

    // Private windows use the stronger resist-fingerprinting mode (RFP), whose
    // only exceptions are the ones made in private windows this session.
    let exempt = [...this._privateRelaxed].flatMap(site => [site, `*.${site}`]);
    setDefault(RFP_EXEMPT_PREF, exempt.join(",") || RFP_EXEMPT_NONE);

    setDefault(STRIP_ALLOW_PREF, fixed.join(","));
  },

  /** "standard", "strong" or "blend" (Blend in); anything else is Standard. */
  get fingerprintingLevel() {
    let level = Services.prefs.getStringPref(FINGERPRINTING_LEVEL_PREF, "standard");
    return ["strong", "blend"].includes(level) ? level : "standard";
  },

  /** Strong or Blend in: more than Firefox's defaults, with trusted sites on Standard. */
  get strongFingerprinting() {
    return this.fingerprintingLevel != "standard";
  },

  /** Trusted sites (normal windows), as base domains. */
  listTrusted() {
    let sites = new Set();
    for (let perm of Services.perms.getAllByTypes([KEEP_DATA_PERM])) {
      let principal = perm.principal;
      if (perm.capability == Services.perms.ALLOW_ACTION && principal.isContentPrincipal && !principal.privateBrowsingId) {
        sites.add(principal.baseDomain || principal.host);
      }
    }
    return [...sites].sort();
  },

  /**
   * Firefox's bounce tracking protection deletes the data of sites you only
   * passed through in redirects. A trusted site's logins are kept on
   * purpose, so trusted sites are exempt. Firefox keeps this list in memory,
   * so it's set at every startup.
   */
  _syncBounceExceptions() {
    let btp;
    try {
      btp = Cc["@mozilla.org/bounce-tracking-protection;1"].getService(Ci.nsIBounceTrackingProtection);
    } catch {
      return; // turned off
    }
    let trusted = this.listTrusted();
    let before = this._bounceExempt ?? [];
    let removed = before.filter(site => !trusted.includes(site));
    try {
      if (removed.length) {
        btp.removeSiteHostExceptions(removed);
      }
      if (trusted.length) {
        btp.addSiteHostExceptions(trusted);
      }
      this._bounceExempt = trusted;
    } catch (e) {
      console.error("TwoToned: couldn't update bounce tracking exceptions", e);
    }
  },

  _notify() {
    Services.obs.notifyObservers(null, SITES_TOPIC);
  },
};
