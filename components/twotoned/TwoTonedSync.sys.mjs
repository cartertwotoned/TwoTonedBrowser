/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * TwoToned's settings in Mozilla Sync.
 *
 * Firefox's Sync carries a pref only when services.sync.prefs.sync.<pref> is
 * true on the default branch. This sets that for TwoToned's settings, so they
 * travel with Firefox's "Settings" choice in Sync (end-to-end encrypted, like
 * the rest of Sync). twotoned.sync.settings turns it off.
 *
 * Left out (NOT_SYNCED): API keys, App lock, updates, one-off and internal
 * state, caches, the notes panel's size and position (they depend on the
 * screen), the new tab picture (a file on this computer), site accounts as
 * stored (their containers only exist here; TwoTonedAccounts syncs a copy
 * without them), and "open anyway" exceptions to
 * safety warnings, which stay with the device they were made on.
 *
 * Firefox doesn't sync its sidebar or most of the Firefox settings that
 * TwoToned Settings changes, so those sync here too (FIREFOX_PREFS and
 * SIDEBAR_PREFS). Firefox's own synced settings are left as Firefox has them.
 *
 * The toolbar layout syncs through TwoTonedToolbarSync, without extension
 * buttons. Site notes aren't prefs, so they aren't synced.
 *
 * patches/0014-own-sync-settings-record.patch gives TwoToned its own settings
 * record, so settings (TwoToned's and Firefox's) sync only between TwoToned
 * browsers and never change, or get changed by, Firefox on the same account.
 *
 * Unsent changes are kept (LOCAL_EDITS_PREF). Firefox syncs all settings as
 * one record, and when two devices both have changes, the incoming record
 * wins whole (its settings engine doesn't compare times). So a change made
 * here that hadn't gone out yet was reverted when another device's older
 * copy arrived first, along with every other unsent setting. TwoToned
 * remembers settings changed here until they've been sent, and puts them
 * back after an incoming record overwrote them, so they go out next.
 * Only those settings: everything else follows the incoming record.
 */

import { SHORTCUTS } from "resource:///modules/twotoned/TwoTonedShortcuts.sys.mjs";
import { TwoTonedToolbarSync } from "resource:///modules/twotoned/TwoTonedToolbarSync.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  getFxAccountsSingleton: "resource://gre/modules/FxAccounts.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

// After signing in, Mozilla's account page says it doesn't look like
// Firefox. TwoToned shows Firefox's Sync settings instead, with the account.
const SIGNED_IN_PAGE = "about:preferences#sync";
const SIGN_IN_TOPICS = ["fxaccounts:onlogin", "fxaccounts:onverified"];
// Long enough for the account page to finish its part of signing in.
const SIGNED_IN_DELAY_MS = 1500;

export const SYNC_PREFS = {
  settings: "twotoned.sync.settings",
};

const CONTROL = "services.sync.prefs.sync.";

// Firefox only sends settings after one changes, and ignores incoming ones it
// doesn't sync yet. So when an update adds settings to Sync (1.2.0 added the
// sidebar's), a device could keep its old values for good. Then TwoToned
// fetches the synced copy again once, and shares what it has after.
const SYNCED_SET_PREF = "twotoned.sync.syncedSet";
const SHARE_PREF = "twotoned.sync.shareAfterSync";
const PREFS_LAST_SYNC = "services.sync.prefs.lastSync";
const PREFS_MODIFIED = "services.sync.engine.prefs.modified";
// Settings changed on this device and not sent yet: { name: { t, v } }
// (t "d" means reset to the default).
const LOCAL_EDITS_PREF = "twotoned.sync.localEdits";
const MAX_LOCAL_EDITS = 200;

/** Firefox settings that TwoToned Settings changes (also saved with "Your TwoToned settings"). */
export const FIREFOX_PREFS = [
  "sidebar.verticalTabs",
  "browser.startup.page",
  "browser.startup.homepage",
  "network.trr.mode",
  "privacy.sanitize.sanitizeOnShutdown",
  "privacy.clearOnShutdown_v2.cookiesAndStorage",
  "privacy.query_stripping.enabled",
  "privacy.query_stripping.enabled.pbmode",
  "privacy.resistFingerprinting.pbmode",
  "privacy.resistFingerprinting.letterboxing",
  "extensions.unifiedExtensions.button.always_visible",
  "browser.tabs.fadeOutExplicitlyUnloadedTabs",
  "media.videocontrols.picture-in-picture.video-toggle.enabled",
  "media.videocontrols.picture-in-picture.enable-when-switching-tabs.enabled",
  "media.videocontrols.picture-in-picture.urlbar-button.enabled",
  "media.videocontrols.picture-in-picture.display-text-tracks.enabled",
];

// Encrypted DNS can need turning off on one network (some work and school
// networks block it), so that stays with the device.
const NOT_SYNCED_FIREFOX = ["network.trr.mode"];

/**
 * The sidebar's own settings: which tools it shows and in what order, which
 * side it's on, and whether it stays open, collapses or hides.
 */
const SIDEBAR_PREFS = [
  "sidebar.verticalTabs",
  "sidebar.main.tools",
  "sidebar.position_start",
  "sidebar.visibility",
  "sidebar.expandOnHover",
];

// Prefs, or prefixes ending in ".", that never sync.
const NOT_SYNCED = [
  "twotoned.passwords.reminded",
  "twotoned.passwords.osAuth",
  // A NextDNS ID or custom DNS address can be personal or work on one network
  // only; the provider choice itself syncs (TwoTonedDNS).
  "twotoned.dns.nextdns",
  "twotoned.dns.custom",
  "twotoned.ubo.setup",
  "twotoned.sitecheck.key.",
  "twotoned.lock.",
  "twotoned.claude.",
  "twotoned.update.",
  "twotoned.version",
  "twotoned.ui.version",
  "twotoned.sync.",
  "twotoned.defaultBrowser.asked",
  "twotoned.welcome.shown",
  "twotoned.bookmarks.",
  "twotoned.burner.pending",
  "twotoned.search.currencyRates",
  "twotoned.notes.width",
  "twotoned.notes.floating",
  "twotoned.newtab.image",
  "twotoned.accounts",
  "twotoned.safety.allowed",
  "twotoned.safety.dismissed",
  "twotoned.sites.syncMerged",
  "twotoned.accounts.syncMerged",
  "twotoned.windows.",
];

export const TwoTonedSync = {
  _initialized: false,

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    Services.prefs.addObserver(SYNC_PREFS.settings, () => this.apply());
    this.apply();
    this._checkNewSettings();
    Services.obs.addObserver(this, "weave:engine:sync:start");
    Services.obs.addObserver(this, "weave:engine:sync:finish");
    Services.obs.addObserver(this, "weave:engine:sync:error");
    Services.prefs.addObserver("twotoned.", this);
    for (let name of this.firefoxPrefs()) {
      Services.prefs.addObserver(name, this);
    }
    for (let topic of SIGN_IN_TOPICS) {
      Services.obs.addObserver(this, topic);
    }
    TwoTonedToolbarSync.init();
  },

  observe(subject, topic, data) {
    if (topic == "nsPref:changed") {
      this._recordLocalEdit(data);
      return;
    }
    if (topic == "weave:engine:sync:start") {
      if (data == "prefs") {
        // Changes from here until it finishes are the incoming record's.
        this._applyingIncoming = true;
      }
      return;
    }
    if (topic == "weave:engine:sync:error") {
      if (data == "prefs") {
        this._applyingIncoming = false;
        this._keepLocalEdits();
      }
      return;
    }
    if (topic == "weave:engine:sync:finish") {
      if (data == "prefs") {
        this._applyingIncoming = false;
        this._keepLocalEdits();
      }
      if (data == "prefs" && Services.prefs.getBoolPref(SHARE_PREF, false)) {
        // The synced copy is applied; send this device's settings with it.
        Services.prefs.clearUserPref(SHARE_PREF);
        Services.prefs.setBoolPref(PREFS_MODIFIED, true);
      }
      return;
    }
    if (SIGN_IN_TOPICS.includes(topic)) {
      this._afterSignIn().catch(console.error);
    }
  },

  _isTracked(name) {
    // Synced settings only change with a TwoToned update, so once is enough.
    this._tracked ??= new Set([...this.syncedPrefs(), ...this.firefoxPrefs()]);
    return this._tracked.has(name);
  },

  _readLocalEdits() {
    try {
      let edits = JSON.parse(Services.prefs.getStringPref(LOCAL_EDITS_PREF, "{}"));
      return edits && typeof edits == "object" && !Array.isArray(edits) ? edits : {};
    } catch {
      return {};
    }
  },

  _writeLocalEdits(edits) {
    let names = Object.keys(edits);
    if (!names.length) {
      Services.prefs.clearUserPref(LOCAL_EDITS_PREF);
      return;
    }
    // The oldest go first if there are ever too many.
    let kept = Object.fromEntries(names.slice(-MAX_LOCAL_EDITS).map(name => [name, edits[name]]));
    Services.prefs.setStringPref(LOCAL_EDITS_PREF, JSON.stringify(kept));
  },

  _currentValue(name) {
    if (!Services.prefs.prefHasUserValue(name)) {
      return { t: "d" };
    }
    switch (Services.prefs.getPrefType(name)) {
      case Services.prefs.PREF_BOOL:
        return { t: "b", v: Services.prefs.getBoolPref(name) };
      case Services.prefs.PREF_INT:
        return { t: "i", v: Services.prefs.getIntPref(name) };
      default:
        return { t: "s", v: Services.prefs.getStringPref(name) };
    }
  },

  /** A synced setting changed on this device (not by an incoming record). */
  _recordLocalEdit(name) {
    if (this._applyingIncoming || this._restoring || !this.enabled || !this._isTracked(name)) {
      return;
    }
    let edits = this._readLocalEdits();
    delete edits[name]; // so it counts as the newest
    edits[name] = this._currentValue(name);
    this._writeLocalEdits(edits);
  },

  /**
   * After the settings synced: edits that are still in place went out (or
   * came back the same) and are forgotten; ones the incoming record
   * overwrote are put back, which marks them to go out next time.
   */
  _keepLocalEdits() {
    let edits = this._readLocalEdits();
    let remaining = {};
    this._restoring = true;
    try {
      for (let [name, edit] of Object.entries(edits)) {
        let now = this._currentValue(name);
        if (now.t == edit.t && now.v === edit.v) {
          continue;
        }
        remaining[name] = edit;
        try {
          switch (edit.t) {
            case "d":
              Services.prefs.clearUserPref(name);
              break;
            case "b":
              Services.prefs.setBoolPref(name, edit.v);
              break;
            case "i":
              Services.prefs.setIntPref(name, edit.v);
              break;
            case "s":
              Services.prefs.setStringPref(name, edit.v);
              break;
          }
        } catch (e) {
          console.error(`TwoToned: couldn't keep the change to ${name}`, e);
          delete remaining[name];
        }
      }
    } finally {
      this._restoring = false;
    }
    if (Object.keys(remaining).length) {
      // Make sure they go out even if Firefox didn't notice the change back.
      Services.prefs.setBoolPref(PREFS_MODIFIED, true);
    }
    this._writeLocalEdits(remaining);
  },

  /** Swaps the Mozilla account tab for the Sync settings once signed in. */
  async _afterSignIn() {
    let user = await lazy.getFxAccountsSingleton().getSignedInUser();
    if (!user?.verified) {
      // Still confirming (a code by email): the account page is in use.
      return;
    }
    let host;
    try {
      host = new URL(Services.prefs.getStringPref("identity.fxaccounts.remote.root", "")).host;
    } catch {
      return;
    }
    await new Promise(resolve => lazy.setTimeout(resolve, SIGNED_IN_DELAY_MS));
    for (let win of Services.wm.getEnumerator("navigator:browser")) {
      if (win.closed || !win.gBrowser) {
        continue;
      }
      for (let tab of win.gBrowser.tabs) {
        let uri = tab.linkedBrowser.currentURI;
        if (["http", "https"].includes(uri?.scheme) && uri.host == host) {
          tab.linkedBrowser.loadURI(Services.io.newURI(SIGNED_IN_PAGE), {
            triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
          });
          win.gBrowser.selectedTab = tab;
          win.focus();
          return;
        }
      }
    }
  },

  get enabled() {
    return Services.prefs.getBoolPref(SYNC_PREFS.settings, true);
  },

  isSynced(name) {
    return name.startsWith("twotoned.") && !NOT_SYNCED.some(rule => (rule.endsWith(".") ? name.startsWith(rule) : name == rule));
  },

  /** Every TwoToned pref that syncs: those with defaults, plus the shortcuts. */
  syncedPrefs() {
    let names = new Set(Services.prefs.getDefaultBranch("").getChildList("twotoned."));
    for (let shortcut of Object.values(SHORTCUTS)) {
      names.add(shortcut.pref);
    }
    return [...names].filter(name => this.isSynced(name)).sort();
  },

  /**
   * Firefox prefs TwoToned syncs. Ones Firefox already syncs itself (it sets
   * their control pref) stay under Firefox's control, so turning TwoToned's
   * sync off never stops Firefox's.
   */
  firefoxPrefs() {
    // Worked out once, before apply() sets any control prefs of its own.
    if (!this._firefoxPrefs) {
      let defaults = Services.prefs.getDefaultBranch("");
      this._firefoxPrefs = [...new Set([...FIREFOX_PREFS, ...SIDEBAR_PREFS])].filter(
        name => !NOT_SYNCED_FIREFOX.includes(name) && !defaults.getBoolPref(CONTROL + name, false)
      );
    }
    return this._firefoxPrefs;
  },

  /** Refetches the synced settings once when this version syncs new ones. */
  _checkNewSettings() {
    if (!this.enabled) {
      return;
    }
    let names = [...this.syncedPrefs(), ...this.firefoxPrefs()].sort().join(",");
    // A short fingerprint of the list (FNV-1a), not the list itself.
    let hash = 0x811c9dc5;
    for (let i = 0; i < names.length; i++) {
      hash = Math.imul(hash ^ names.charCodeAt(i), 0x01000193) >>> 0;
    }
    let set = `${hash.toString(16)}:${names.length}`;
    if (Services.prefs.getStringPref(SYNCED_SET_PREF, "") == set) {
      return;
    }
    Services.prefs.setStringPref(SYNCED_SET_PREF, set);
    if (Services.prefs.prefHasUserValue(PREFS_LAST_SYNC)) {
      // Not set on a device that has never synced: it fetches everything anyway.
      Services.prefs.setStringPref(PREFS_LAST_SYNC, "0");
      Services.prefs.setBoolPref(SHARE_PREF, true);
    }
  },

  apply() {
    let defaults = Services.prefs.getDefaultBranch("");
    let on = this.enabled;
    for (let name of [...this.syncedPrefs(), ...this.firefoxPrefs()]) {
      defaults.setBoolPref(CONTROL + name, on);
    }
  },
};
