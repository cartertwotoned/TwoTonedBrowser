/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * What opens when TwoToned starts (Settings › When TwoToned starts):
 *   restore: your tabs from last time (Firefox's browser.startup.page = 3)
 *   newtab:  the TwoToned new tab page
 *   pages:   pages you choose, each in its own tab
 *
 * Firefox does the opening: newtab and pages set browser.startup.page = 1 and
 * browser.startup.homepage to the page, or the pages joined with "|". The
 * list is also kept in twotoned.startup.pages, so it isn't lost while another
 * choice is picked.
 */

export const NEWTAB_URL = "chrome://browser/content/twotoned/newtab.html";
const PAGES_PREF = "twotoned.startup.pages"; // JSON array of addresses
const MODE_PREF = "twotoned.startup.mode"; // newtab or pages, while page = 1
const MAX_PAGES = 20;

export const TwoTonedStartPages = {
  MAX_PAGES,

  mode() {
    if (Services.prefs.getIntPref("browser.startup.page", 3) == 3) {
      return "restore";
    }
    return Services.prefs.getStringPref(MODE_PREF, "newtab") == "pages" ? "pages" : "newtab";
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
    if (mode == "restore") {
      Services.prefs.setIntPref("browser.startup.page", 3);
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
      Services.prefs.getStringPref(MODE_PREF, "newtab") == "pages" && pages.length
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
