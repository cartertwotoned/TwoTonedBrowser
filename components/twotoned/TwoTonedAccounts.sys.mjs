/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Per-site accounts: be logged in to one site as different people and switch
 * from the TwoToned menu.
 *
 * Your main account is your normal cookies. Each extra account is its own
 * container (cookie jar) from a range kept for accounts, with no entry in
 * Firefox's container list. Switching reopens only the current tab, at the
 * same address, in the chosen account. Other tabs stay as they are.
 *
 * New tabs use the account you used last for the site: Firefox's
 * switch-during-navigation feature asks ContextualIdentityService which
 * container a page should load in, and patches/0009-account-switcher.patch
 * passes that question to containerForNavigation() below. Only tabs outside
 * any container are moved; a tab already in an account, a burner or one of
 * your own containers stays where it is. patches/0010-account-same-site.patch
 * keeps a tab in its account while it stays on the same site, so only a new
 * tab or a page arriving from another site uses the account you used last.
 * patches/0009 also stops outside links from copying an open tab's account.
 *
 * Like your main account, extra accounts stay logged in after TwoToned closes
 * only if the site is trusted.
 *
 * Sync: the list of accounts (sites, names and colors, never logins) is
 * mirrored into twotoned.accounts.synced, a synced pref. Each account has a
 * random key so devices can match it up; container ids stay local. Accounts
 * arriving from another device get a container here and are signed out
 * until you sign in on this device. The first time a list arrives it's merged
 * with this device's accounts; after that, removing an account on one device
 * removes it (and signs it out) on the others.
 */

import { DEFAULTS as ACCENT_DEFAULTS, PREFS as ACCENT_PREFS, sanitizeColor } from "resource:///modules/twotoned/TwoTonedAccent.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  TwoTonedBurner: "resource:///modules/twotoned/TwoTonedBurner.sys.mjs",
});

// Keep clear of the burner range (TwoTonedBurner.sys.mjs) and of
// Firefox's internal containers near UINT32_MAX.
export const ACCOUNT_MIN = 0x7f000000;
export const ACCOUNT_MAX = 0x7fff0000; // exclusive

const PREF = "twotoned.accounts";
const SYNCED_PREF = "twotoned.accounts.synced";
const SYNC_MERGED_PREF = "twotoned.accounts.syncMerged";
const SITE_PATTERN = /^[a-z0-9.-]+$/;
const KEY_PATTERN = /^[0-9a-f-]{36}$/;
export const ACCOUNTS_TOPIC = "twotoned-accounts-changed";
const MAIN_NAME = "Main account";

// Accounts are shown in your second color (Settings › Appearance) unless you
// pick a color for one in Settings › Sites. Older versions gave each new
// account one of these; they're cleared once, so those accounts follow the
// second color too.
const OLD_AUTO_COLORS = ["#F97316", "#22C55E", "#EC4899", "#EAB308", "#14B8A6", "#EF4444"];
const OLD_COLORS_CLEARED_PREF = "twotoned.accounts.autoColorsCleared";

function cleanColor(value) {
  return /^#[0-9a-f]{6}$/i.test(value ?? "") ? value.toUpperCase() : null;
}

/**
 * Stored as JSON: { next, sites: { "example.com": { recent, mainName, accounts: [{ id, name }] } } }.
 * recent is the id of the account used last (0 for the main account); mainName,
 * if set, is the name you gave the main account on that site.
 */
function load() {
  try {
    let data = JSON.parse(Services.prefs.getStringPref(PREF, "{}"));
    data.sites ??= {};
    data.next ??= ACCOUNT_MIN;
    return data;
  } catch {
    return { next: ACCOUNT_MIN, sites: {} };
  }
}

function newKey() {
  return Services.uuid.generateUUID().toString().slice(1, -1);
}

function cleanName(value) {
  return typeof value == "string" ? value.trim().slice(0, 40) : "";
}

function save(data) {
  for (let [site, entry] of Object.entries(data.sites)) {
    if (!entry.accounts.length) {
      delete data.sites[site];
    }
    for (let account of entry.accounts) {
      if (!KEY_PATTERN.test(account.key ?? "")) {
        account.key = newKey(); // so it can sync
      }
    }
  }
  Services.prefs.setStringPref(PREF, JSON.stringify(data));
  Services.obs.notifyObservers(null, ACCOUNTS_TOPIC);
}

function siteOf(uri) {
  if (!uri || !["http", "https"].includes(uri.scheme)) {
    return null;
  }
  try {
    return Services.eTLD.getBaseDomain(uri).toLowerCase();
  } catch {
    return uri.host?.toLowerCase() || null;
  }
}

export const TwoTonedAccounts = {
  isAccountContext(userContextId) {
    let id = Number(userContextId);
    return id >= ACCOUNT_MIN && id < ACCOUNT_MAX;
  },

  siteOf,

  /** The site's accounts, main account first: [{ id, name }]. */
  list(site) {
    let entry = load().sites[site];
    return [{ id: 0, name: entry?.mainName || MAIN_NAME }, ...(entry?.accounts ?? [])];
  },

  /** Every site with extra accounts: [{ site, recent, accounts }]. */
  listAll() {
    return Object.entries(load().sites)
      .map(([site, entry]) => ({ site, ...entry }))
      .sort((a, b) => a.site.localeCompare(b.site));
  },

  /** The color you picked for the account, or null if it follows your second color. */
  ownColorOf(userContextId) {
    if (!this.isAccountContext(userContextId)) {
      return null;
    }
    for (let entry of Object.values(load().sites)) {
      let account = entry.accounts.find(a => a.id == userContextId);
      if (account) {
        return cleanColor(account.color);
      }
    }
    return null;
  },

  /** Your second color, which accounts use unless you pick one. */
  get defaultColor() {
    return sanitizeColor(Services.prefs.getStringPref(ACCENT_PREFS.secondary, ""), ACCENT_DEFAULTS.secondary);
  },

  /** The account's color, for its tab label and stripe. */
  colorOf(userContextId) {
    if (!this.isAccountContext(userContextId)) {
      return null;
    }
    return this.ownColorOf(userContextId) ?? this.defaultColor;
  },

  /** Sets the account's color; null puts it back to your second color. */
  setColor(site, id, color) {
    let data = load();
    let account = data.sites[site]?.accounts.find(a => a.id == id);
    if (!account) {
      return;
    }
    color = cleanColor(color);
    if (color) {
      account.color = color;
    } else {
      delete account.color;
    }
    save(data);
  },

  nameOf(userContextId) {
    if (!this.isAccountContext(userContextId)) {
      return null;
    }
    for (let entry of Object.values(load().sites)) {
      let account = entry.accounts.find(a => a.id == userContextId);
      if (account) {
        return account.name;
      }
    }
    return null;
  },

  recent(site) {
    return load().sites[site]?.recent ?? 0;
  },

  /** Adds an account for the site and returns its id. */
  add(site) {
    let data = load();
    let entry = (data.sites[site] ??= { recent: 0, accounts: [] });
    let id = data.next;
    data.next = id + 1 < ACCOUNT_MAX ? id + 1 : ACCOUNT_MIN;
    let number = entry.accounts.length + 2;
    let taken = new Set(entry.accounts.map(a => a.name));
    while (taken.has(`Account ${number}`)) {
      number++;
    }
    entry.accounts.push({ id, key: newKey(), name: `Account ${number}` });
    save(data);
    return id;
  },

  /** Renames an account; id 0 is the site's main account (blank resets it). */
  rename(site, id, name) {
    name = name.trim().slice(0, 40);
    let data = load();
    let entry = data.sites[site];
    if (id == 0) {
      if (entry) {
        if (name && name != MAIN_NAME) {
          entry.mainName = name;
        } else {
          delete entry.mainName;
        }
        save(data);
      }
      return;
    }
    let account = entry?.accounts.find(a => a.id == id);
    if (account && name) {
      account.name = name;
      save(data);
    }
  },

  /** Removes an account, signing it out: its cookies and site data are deleted. */
  remove(site, id) {
    let data = load();
    let entry = data.sites[site];
    if (!entry) {
      return;
    }
    entry.accounts = entry.accounts.filter(a => a.id != id);
    // Back to the main account, which is also where its open tabs move.
    entry.recent = 0;
    save(data);
    for (let win of Services.wm.getEnumerator("navigator:browser")) {
      for (let tab of [...(win.gBrowser?.tabs ?? [])]) {
        if (tab.userContextId == id) {
          this._reopen(tab, 0);
        }
      }
    }
    Services.clearData.deleteDataFromOriginAttributesPattern({ userContextId: id });
  },

  _setRecent(site, id) {
    let data = load();
    let entry = data.sites[site];
    if (entry && entry.recent != id) {
      entry.recent = id;
      save(data);
    }
  },

  /** The account the tab is using for its site (0 for the main account). */
  current(tab) {
    return this.isAccountContext(tab.userContextId) ? tab.userContextId : 0;
  },

  /**
   * Reopens the tab at the same address in another account of its site, and
   * makes that the account new tabs use.
   */
  switchTab(tab, id) {
    let site = siteOf(tab.linkedBrowser.currentURI);
    if (!site) {
      return null;
    }
    this._setRecent(site, id);
    if (this.current(tab) == id) {
      return tab;
    }
    return this._reopen(tab, id);
  },

  /** Replaces the tab with one at the same address in another container. */
  _reopen(tab, userContextId) {
    let gBrowser = tab.ownerDocument.defaultView.gBrowser;
    let wasSelected = gBrowser.selectedTab == tab;
    let newTab = gBrowser.addTab(tab.linkedBrowser.currentURI.spec, {
      userContextId,
      tabIndex: tab.index + 1,
      pinned: tab.pinned,
      triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
    });
    if (wasSelected) {
      gBrowser.selectedTab = newTab;
    }
    gBrowser.removeTab(tab, { skipPermitUnload: false });
    return newTab;
  },

  /** Called by ContextualIdentityService (patches/0009); null keeps Firefox's choice. */
  containerForNavigation(uri, baselineUserContextId) {
    if (baselineUserContextId != 0) {
      return null;
    }
    let site = siteOf(uri);
    let recent = site ? this.recent(site) : 0;
    // Otherwise an untrusted site may open in a burner (Settings › Tabs).
    return recent || lazy.TwoTonedBurner.contextForNavigation(uri, baselineUserContextId);
  },

  // ---- Tab labels ----

  _initialized: false,

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    this._addKeys();
    this._clearOldAutoColors();
    this._writeSynced();
    Services.prefs.addObserver(SYNCED_PREF, () => this._onSyncedChanged());
    Services.obs.addObserver(this, "browser-delayed-startup-finished");
    Services.obs.addObserver(this, ACCOUNTS_TOPIC);
    for (let win of Services.wm.getEnumerator("navigator:browser")) {
      if (win.gBrowserInit?.delayedStartupFinished) {
        this._setUpWindow(win);
      }
    }
  },

  observe(subject, topic) {
    if (topic == "browser-delayed-startup-finished") {
      this._setUpWindow(subject);
    } else if (topic == ACCOUNTS_TOPIC) {
      this._writeSynced();
      for (let win of Services.wm.getEnumerator("navigator:browser")) {
        for (let tab of win.gBrowser?.tabs ?? []) {
          this._labelTab(tab);
        }
      }
    }
  },

  /** Once: accounts with the color an older version picked follow the second color. */
  _clearOldAutoColors() {
    if (Services.prefs.getBoolPref(OLD_COLORS_CLEARED_PREF, false)) {
      return;
    }
    let data = load();
    for (let entry of Object.values(data.sites)) {
      for (let account of entry.accounts) {
        if (OLD_AUTO_COLORS.includes(cleanColor(account.color))) {
          delete account.color;
        }
      }
    }
    save(data);
    Services.prefs.setBoolPref(OLD_COLORS_CLEARED_PREF, true);
  },

  // ---- Sync ----

  /** Accounts made before sync have no key yet. */
  _addKeys() {
    let data = load();
    let changed = false;
    for (let entry of Object.values(data.sites)) {
      for (let account of entry.accounts) {
        if (!KEY_PATTERN.test(account.key ?? "")) {
          account.key = newKey();
          changed = true;
        }
      }
    }
    if (changed) {
      save(data);
    }
  },

  /** What syncs: { site: { mainName?, accounts: [{ key, name, color }] } }, sorted. */
  _syncedList() {
    let data = load();
    let list = {};
    for (let site of Object.keys(data.sites).sort()) {
      let entry = data.sites[site];
      let accounts = entry.accounts
        .filter(a => KEY_PATTERN.test(a.key ?? ""))
        .map(a => ({ key: a.key, name: a.name, color: cleanColor(a.color) }));
      if (accounts.length) {
        list[site] = entry.mainName ? { mainName: entry.mainName, accounts } : { accounts };
      }
    }
    return list;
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
    let list = {};
    for (let [site, entry] of Object.entries(parsed)) {
      site = String(site).toLowerCase();
      if (!SITE_PATTERN.test(site) || !Array.isArray(entry?.accounts)) {
        continue;
      }
      let accounts = entry.accounts
        .filter(a => KEY_PATTERN.test(a?.key ?? "") && cleanName(a.name))
        .map(a => ({ key: a.key, name: cleanName(a.name), color: cleanColor(a.color) }));
      if (accounts.length) {
        list[site] = { mainName: cleanName(entry.mainName), accounts };
      }
    }
    return list;
  },

  _writeSynced() {
    let list = this._syncedList();
    let value = Object.keys(list).length ? JSON.stringify(list) : "";
    if (Services.prefs.getStringPref(SYNCED_PREF, "") != value) {
      this._writing = true;
      try {
        Services.prefs.setStringPref(SYNCED_PREF, value);
      } finally {
        this._writing = false;
      }
    }
  },

  /** A list arrived from another device: add, rename and remove accounts to match. */
  _onSyncedChanged() {
    if (this._writing) {
      return;
    }
    let incoming = this._readSynced();
    let merge = !Services.prefs.getBoolPref(SYNC_MERGED_PREF, false);
    Services.prefs.setBoolPref(SYNC_MERGED_PREF, true);

    let data = load();
    let removed = [];
    for (let [site, wanted] of Object.entries(incoming)) {
      let entry = (data.sites[site] ??= { recent: 0, accounts: [] });
      if (wanted.mainName) {
        entry.mainName = wanted.mainName;
      } else if (!merge) {
        delete entry.mainName;
      }
      for (let account of wanted.accounts) {
        let local = entry.accounts.find(a => a.key == account.key);
        if (local) {
          local.name = account.name;
          if (account.color) {
            local.color = account.color;
          } else {
            delete local.color;
          }
        } else {
          let id = data.next;
          data.next = id + 1 < ACCOUNT_MAX ? id + 1 : ACCOUNT_MIN;
          entry.accounts.push({ id, key: account.key, name: account.name, ...(account.color ? { color: account.color } : {}) });
        }
      }
    }
    if (!merge) {
      for (let [site, entry] of Object.entries(data.sites)) {
        let keys = new Set((incoming[site]?.accounts ?? []).map(a => a.key));
        for (let account of entry.accounts) {
          if (!keys.has(account.key)) {
            removed.push([site, account.id]);
          }
        }
      }
    }
    // Saving writes the list back out: after a merge it has this device's too.
    save(data);
    for (let [site, id] of removed) {
      this.remove(site, id);
    }
  },

  _setUpWindow(win) {
    if (!win.gBrowser || lazy.PrivateBrowsingUtils.isWindowPrivate(win)) {
      return;
    }
    win.windowUtils.loadSheetUsingURIString(
      "data:text/css;charset=utf-8," +
        encodeURIComponent(`
          .tabbrowser-tab[twotoned-account] .tab-label-container::before {
            content: var(--twotoned-account);
            color: var(--twotoned-account-color, var(--twotoned-accent-secondary, #8b4fc9));
            font-weight: 600;
          }
          .tabbrowser-tab[twotoned-account] .tab-background {
            box-shadow: inset 3px 0 0 var(--twotoned-account-color, var(--twotoned-accent-secondary, #8b4fc9)) !important;
          }
        `),
      win.windowUtils.AUTHOR_SHEET
    );
    for (let tab of win.gBrowser.tabs) {
      this._labelTab(tab);
    }
    win.gBrowser.tabContainer.addEventListener("TabOpen", e => this._labelTab(e.target));
  },

  /** Shows the account's name on tabs in an extra account. */
  _labelTab(tab) {
    let name = this.nameOf(tab.userContextId);
    if (name) {
      tab.setAttribute("twotoned-account", "true");
      tab.style.setProperty("--twotoned-account", JSON.stringify(`${name} · `));
      // No color of its own: the stylesheet uses the second color, and follows it when it changes.
      let color = this.ownColorOf(tab.userContextId);
      if (color) {
        tab.style.setProperty("--twotoned-account-color", color);
      } else {
        tab.style.removeProperty("--twotoned-account-color");
      }
    } else if (tab.hasAttribute("twotoned-account")) {
      tab.removeAttribute("twotoned-account");
      tab.style.removeProperty("--twotoned-account");
      tab.style.removeProperty("--twotoned-account-color");
    }
  },
};
