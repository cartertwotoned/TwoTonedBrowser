/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * History only for trusted sites (Settings › Privacy, off by default).
 *
 * When it's on, a visit to a site you haven't trusted (TwoToned menu › Trust
 * this site) is taken out of history a moment after Firefox records it, so
 * it doesn't show in History, address bar suggestions or the new tab page.
 * Bookmarks and lists keep their pages. Open tabs, and Back and Forward in
 * them, aren't touched. Only visits from now on are affected: turning it on
 * doesn't delete earlier history.
 *
 * Firefox has no switch to skip recording a single site, so the visit is
 * written and then removed (normally within a couple of seconds).
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PlacesUtils: "resource://gre/modules/PlacesUtils.sys.mjs",
  TwoTonedSites: "resource:///modules/twotoned/TwoTonedSites.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

export const HISTORY_TRUSTED_ONLY_PREF = "twotoned.history.trustedOnly";
const REMOVE_AFTER_MS = 1500;

export const TwoTonedHistory = {
  _pending: new Set(),
  _timer: null,
  _listening: false,

  init() {
    this._listener = events => this._onVisits(events);
    Services.prefs.addObserver(HISTORY_TRUSTED_ONLY_PREF, () => this._update());
    this._update();
  },

  get enabled() {
    return Services.prefs.getBoolPref(HISTORY_TRUSTED_ONLY_PREF, false);
  },

  _update() {
    if (this.enabled == this._listening) {
      return;
    }
    this._listening = this.enabled;
    if (this._listening) {
      lazy.PlacesUtils.observers.addListener(["page-visited"], this._listener);
    } else {
      lazy.PlacesUtils.observers.removeListener(["page-visited"], this._listener);
      this._pending.clear();
    }
  },

  /** Whether a visit to this address is kept: trusted sites, and anything that isn't a website. */
  keeps(url) {
    let uri;
    try {
      uri = Services.io.newURI(url);
    } catch {
      return true;
    }
    let site = lazy.TwoTonedSites.siteForURI(uri);
    return !site || lazy.TwoTonedSites.isTrusted(site);
  },

  _onVisits(events) {
    for (let event of events) {
      if (event.type == "page-visited" && !this.keeps(event.url)) {
        this._pending.add(event.url);
      }
    }
    if (this._pending.size && !this._timer) {
      // Batched, and after redirects and the page title have been recorded.
      this._timer = lazy.setTimeout(() => this._flush(), REMOVE_AFTER_MS);
    }
  },

  async _flush() {
    this._timer = null;
    let urls = [...this._pending].filter(url => !this.keeps(url));
    this._pending.clear();
    if (!urls.length || !this.enabled) {
      return;
    }
    try {
      await lazy.PlacesUtils.history.remove(urls);
    } catch (e) {
      console.error("TwoToned: couldn't remove history of untrusted sites", e);
    }
  },
};
