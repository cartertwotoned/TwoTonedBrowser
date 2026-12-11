/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * What opens when TwoToned starts (Settings › When TwoToned starts):
 *   restore: your tabs from last time (Firefox's browser.startup.page = 3)
 *   newtab:  the TwoToned new tab page
 *   pages:   pages you choose, each in its own tab
 *   both:    your tabs from last time, plus the pages you choose that aren't
 *            open already
 *
 * Firefox does the opening for the first three: newtab and pages set
 * browser.startup.page = 1 and browser.startup.homepage to the page, or the
 * pages joined with "|". For both, Firefox restores the tabs (page = 3) and
 * TwoToned then opens each chosen page that no tab already shows, so they
 * don't pile up over restarts. The list is also kept in twotoned.startup.pages,
 * so it isn't lost while another choice is picked.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  SessionStore: "moz-src:///browser/components/sessionstore/SessionStore.sys.mjs",
});

export const NEWTAB_URL = "chrome://browser/content/twotoned/newtab.html";
const PAGES_PREF = "twotoned.startup.pages"; // JSON array of addresses
const MODE_PREF = "twotoned.startup.mode"; // newtab or pages while page = 1; restore or both while page = 3
const MAX_PAGES = 20;

// Pages that a tab "already shows": on the same site, at the page or below it.
function shows(page, address) {
  let a, b;
  try {
    a = new URL(page);
    b = new URL(address);
  } catch {
    return false;
  }
  let host = url => url.hostname.replace(/^www\./, "");
  if (!["http:", "https:"].includes(b.protocol) || host(a) != host(b)) {
    return false;
  }
  let path = a.pathname.replace(/\/+$/, "");
  let other = b.pathname.replace(/\/+$/, "");
  if (a.search && a.search != b.search) {
    return false;
  }
  return other == path || other.startsWith(path + "/");
}

const BLANK_PAGES = ["about:blank", "about:home", "about:newtab", "about:privatebrowsing", NEWTAB_URL];

export const TwoTonedStartPages = {
  MAX_PAGES,

  mode() {
    let saved = Services.prefs.getStringPref(MODE_PREF, "newtab");
    if (Services.prefs.getIntPref("browser.startup.page", 3) == 3) {
      return saved == "both" ? "both" : "restore";
    }
    return saved == "pages" ? "pages" : "newtab";
  },

  /** Whether the chosen pages open at startup (alone, or with last time's tabs). */
  usesPages(mode = this.mode()) {
    return mode == "pages" || mode == "both";
  },

  _initialized: false,

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    Services.obs.addObserver(this, "sessionstore-windows-restored");
  },

  observe(subject, topic) {
    if (topic == "sessionstore-windows-restored") {
      Services.obs.removeObserver(this, topic);
      if (this.mode() == "both") {
        this.openMissing();
      }
    }
  },

  /** Every address open in a normal window, including tabs not loaded yet. */
  _openAddresses() {
    let addresses = [];
    for (let win of Services.wm.getEnumerator("navigator:browser")) {
      if (win.closed || !win.gBrowser || lazy.PrivateBrowsingUtils.isWindowPrivate(win)) {
        continue;
      }
      for (let tab of win.gBrowser.tabs) {
        addresses.push(tab.linkedBrowser.currentURI?.spec);
        try {
          let state = JSON.parse(lazy.SessionStore.getTabState(tab));
          addresses.push(state.entries?.[(state.index ?? state.entries.length) - 1]?.url);
        } catch {}
      }
    }
    return addresses.filter(Boolean);
  },

  /** Opens each chosen page no tab shows yet, in the background, after the restored tabs. */
  openMissing() {
    let win = Services.wm.getMostRecentWindow("navigator:browser");
    if (!win?.gBrowser || lazy.PrivateBrowsingUtils.isWindowPrivate(win)) {
      return [];
    }
    let open = this._openAddresses();
    let missing = this.pages().filter(page => !open.some(address => shows(page, address)));
    let gBrowser = win.gBrowser;
    // Nothing came back but a blank tab: use it for the first page.
    let only = gBrowser.tabs.length == 1 ? gBrowser.tabs[0] : null;
    let reuse = only && BLANK_PAGES.includes(only.linkedBrowser.currentURI?.spec);
    let triggeringPrincipal = Services.scriptSecurityManager.getSystemPrincipal();
    missing.forEach((page, i) => {
      if (i == 0 && reuse) {
        only.linkedBrowser.fixupAndLoadURIString(page, { triggeringPrincipal });
      } else {
        gBrowser.addTab(page, { triggeringPrincipal, inBackground: true, skipAnimation: true });
      }
    });
    return missing;
  },

  pages() {
    try {
      let list = JSON.parse(Services.prefs.getStringPref(PAGES_PREF, "[]"));
      return Array.isArray(list) ? list.filter(u => this.clean(u) == u).slice(0, MAX_PAGES) : [];
    } catch {
      return [];
    }
  },

  setMode(mode) {
    if (mode == "restore" || mode == "both") {
      Services.prefs.setStringPref(MODE_PREF, mode);
      Services.prefs.setIntPref("browser.startup.page", 3);
      this._apply();
      return;
    }
    Services.prefs.setStringPref(MODE_PREF, mode == "pages" ? "pages" : "newtab");
    Services.prefs.setIntPref("browser.startup.page", 1);
    this._apply();
  },

  setPages(list) {
    let clean = [...new Set(list.map(u => this.clean(u)).filter(Boolean))].slice(0, MAX_PAGES);
    Services.prefs.setStringPref(PAGES_PREF, JSON.stringify(clean));
    this._apply();
    return clean;
  },

  _apply() {
    let pages = this.pages();
    let homepage =
      ["pages", "both"].includes(Services.prefs.getStringPref(MODE_PREF, "newtab")) && pages.length
        ? pages.join("|")
        : NEWTAB_URL;
    Services.prefs.setStringPref("browser.startup.homepage", homepage);
  },

  /**
   * An http(s) address from what someone typed ("youtube.com" becomes
   * https://youtube.com/), or null. "|" separates pages in Firefox's pref.
   */
  clean(text) {
    text = String(text ?? "").trim();
    if (!text || text.length > 2000 || /\s/.test(text)) {
      return null;
    }
    if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) {
      text = "https://" + text;
    }
    let url;
    try {
      url = new URL(text);
    } catch {
      return null;
    }
    if (!["http:", "https:"].includes(url.protocol)) {
      return null;
    }
    if (!url.hostname.includes(".") && url.hostname != "localhost") {
      return null;
    }
    return url.href.replaceAll("|", "%7C");
  },
};
