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
 * screen), the new tab picture (a file on this computer), site accounts
 * (their containers only exist here), and "open anyway" exceptions to
 * safety warnings, which stay with the device they were made on.
 *
 * Site notes aren't prefs, so they aren't synced.
 *
 * patches/0014-own-sync-settings-record.patch gives TwoToned its own settings
 * record, so settings (TwoToned's and Firefox's) sync only between TwoToned
 * browsers and never change, or get changed by, Firefox on the same account.
 */

import { SHORTCUTS } from "resource:///modules/twotoned/TwoTonedShortcuts.sys.mjs";

export const SYNC_PREFS = {
  settings: "twotoned.sync.settings",
};

const CONTROL = "services.sync.prefs.sync.";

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

  apply() {
    let defaults = Services.prefs.getDefaultBranch("");
    let on = this.enabled;
    for (let name of this.syncedPrefs()) {
      defaults.setBoolPref(CONTROL + name, on);
    }
  },
};
