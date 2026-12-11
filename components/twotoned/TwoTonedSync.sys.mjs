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
    for (let topic of SIGN_IN_TOPICS) {
      Services.obs.addObserver(this, topic);
    }
    TwoTonedToolbarSync.init();
  },

  observe(subject, topic) {
    if (SIGN_IN_TOPICS.includes(topic)) {
      this._afterSignIn().catch(console.error);
    }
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

  apply() {
    let defaults = Services.prefs.getDefaultBranch("");
    let on = this.enabled;
    for (let name of [...this.syncedPrefs(), ...this.firefoxPrefs()]) {
      defaults.setBoolPref(CONTROL + name, on);
    }
  },
};
