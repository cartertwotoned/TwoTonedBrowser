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
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
});

// Keep clear of the burner range (TwoTonedBurner.sys.mjs) and of
// Firefox's internal containers near UINT32_MAX.
export const ACCOUNT_MIN = 0x7f000000;
export const ACCOUNT_MAX = 0x7fff0000; // exclusive

const PREF = "twotoned.accounts";
export const ACCOUNTS_TOPIC = "twotoned-accounts-changed";
const MAIN_NAME = "Main account";

// New accounts take the next of these; you can pick any color in Settings › Sites.
export const ACCOUNT_COLORS = ["#F97316", "#22C55E", "#EC4899", "#EAB308", "#14B8A6", "#EF4444"];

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

function save(data) {
  for (let [site, entry] of Object.entries(data.sites)) {
    if (!entry.accounts.length) {
      delete data.sites[site];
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

  /** The account's color, for its tab label and stripe. */
  colorOf(userContextId) {
    if (!this.isAccountContext(userContextId)) {
      return null;
    }
    for (let entry of Object.values(load().sites)) {
      let index = entry.accounts.findIndex(a => a.id == userContextId);
      if (index >= 0) {
        let account = entry.accounts[index];
        return cleanColor(account.color) ?? ACCOUNT_COLORS[index % ACCOUNT_COLORS.length];
      }
    }
    return null;
  },

  setColor(site, id, color) {
    let data = load();
    let account = data.sites[site]?.accounts.find(a => a.id == id);
    color = cleanColor(color);
    if (account && color) {
      account.color = color;
      save(data);
    }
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
    let color = ACCOUNT_COLORS[(number - 2) % ACCOUNT_COLORS.length];
    entry.accounts.push({ id, name: `Account ${number}`, color });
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
    return recent || null;
  },

  // ---- Tab labels ----

  _initialized: false,

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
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
      for (let win of Services.wm.getEnumerator("navigator:browser")) {
        for (let tab of win.gBrowser?.tabs ?? []) {
          this._labelTab(tab);
        }
      }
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
            color: var(--twotoned-account-color, var(--twotoned-accent, #1fb0e6));
            font-weight: 600;
          }
          .tabbrowser-tab[twotoned-account] .tab-background {
            box-shadow: inset 3px 0 0 var(--twotoned-account-color, var(--twotoned-accent, #1fb0e6)) !important;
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
      tab.style.setProperty("--twotoned-account-color", this.colorOf(tab.userContextId));
    } else if (tab.hasAttribute("twotoned-account")) {
      tab.removeAttribute("twotoned-account");
      tab.style.removeProperty("--twotoned-account");
      tab.style.removeProperty("--twotoned-account-color");
    }
  },
};
